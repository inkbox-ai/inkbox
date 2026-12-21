//! Establish a byte stream to the tunnel edge. The runtime always performs
//! its own verified TLS + h2 handshake over this stream, including after CONNECT.
use crate::error::{InkboxError, Result};
use http::Uri;
use hyper_util::client::legacy::connect::{
    proxy::{SocksV5, Tunnel},
    HttpConnector,
};
use hyper_util::client::proxy::matcher::{Intercept, Matcher};
use hyper_util::rt::TokioIo;
use std::sync::Arc;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tower_service::Service;

pub(super) trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

pub(super) fn is_configuration_error(err: &InkboxError) -> bool {
    matches!(err, InkboxError::Tunnel(m) if m.starts_with("tunnel-proxy:"))
}

fn invalid() -> InkboxError {
    InkboxError::Tunnel("tunnel-proxy: expected an HTTP, HTTPS or SOCKS5 proxy URL".into())
}

fn route(dst: &Uri, raw: &str, bypass: &str) -> Result<Option<Intercept>> {
    if raw.is_empty() {
        return Ok(None);
    }
    // Matcher ignores malformed URLs. Distinguish that from a deliberate
    // NO_PROXY match before allowing a direct connection.
    let builder = || Matcher::builder().https(raw);
    let proxy = builder().build().intercept(dst).ok_or_else(invalid)?;
    let uri = proxy.uri();
    if !matches!(
        uri.scheme_str(),
        Some("http" | "https" | "socks5" | "socks5h")
    ) || uri.host().unwrap_or_default().is_empty()
        || uri.port_u16() == Some(0)
        || (uri
            .authority()
            .is_some_and(|a| a.as_str() != uri.host().unwrap_or_default())
            && uri.port_u16().is_none())
    {
        return Err(invalid());
    }
    Ok(builder().no(bypass).build().intercept(dst))
}

pub(super) async fn connect(zone: &str, tls: &rustls::ClientConfig) -> Result<Box<dyn Stream>> {
    let env = |keys: &[&str]| {
        keys.iter()
            .filter_map(|key| std::env::var(key).ok())
            .find(|v| !v.is_empty())
            .unwrap_or_default()
    };
    let dst = Uri::builder()
        .scheme("https")
        .authority(zone)
        .path_and_query("/")
        .build()
        .map_err(|_| invalid())?;
    let proxy = route(
        &dst,
        &env(&["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]),
        &env(&["NO_PROXY", "no_proxy"]),
    )?;
    if let Some(proxy) = proxy {
        return via_proxy(dst, proxy, tls.clone()).await;
    }
    let tcp = TcpStream::connect((zone, 443))
        .await
        .map_err(|e| InkboxError::Tunnel(format!("tcp connect {zone}: {e}")))?;
    let _ = tcp.set_nodelay(true);
    Ok(Box::new(tcp))
}

async fn via_proxy(
    dst: Uri,
    proxy: Intercept,
    tls: rustls::ClientConfig,
) -> Result<Box<dyn Stream>> {
    let mut http = HttpConnector::new();
    http.enforce_http(false);
    http.set_nodelay(true);
    let uri = proxy.uri();
    if matches!(uri.scheme_str(), Some("socks5" | "socks5h")) {
        let endpoint = Uri::builder()
            .scheme("http")
            .authority(format!(
                "{}:{}",
                uri.host().ok_or_else(invalid)?,
                uri.port_u16().unwrap_or(1080)
            ))
            .path_and_query("/")
            .build()
            .map_err(|_| invalid())?;
        let mut socks = SocksV5::new(endpoint, http).local_dns(false);
        if let Some((user, password)) = proxy.raw_auth() {
            socks = socks.with_auth(user.to_owned(), password.to_owned());
        }
        let stream = socks
            .call(dst)
            .await
            .map_err(|e| proxy_error(e.to_string()))?;
        return Ok(Box::new(stream.into_inner()));
    }
    let connector = hyper_rustls::HttpsConnector::from((http, Arc::new(tls)));
    let mut tunnel = Tunnel::new(uri.clone(), connector);
    if let Some(auth) = proxy.basic_auth() {
        tunnel = tunnel.with_auth(auth.clone());
    }
    let stream = tunnel
        .call(dst)
        .await
        .map_err(|e| proxy_error(e.to_string()))?;
    Ok(Box::new(TokioIo::new(stream)))
}

// hyper-util's handshake error enums are private. Only stop reconnecting
// on explicit authentication failures; transport errors remain retryable.
fn proxy_error(message: String) -> InkboxError {
    if message.contains("proxy authorization required")
        || message.contains("credentials not accepted")
        || message.contains("does not support user/pass authentication")
    {
        InkboxError::Tunnel("tunnel-proxy: proxy authentication rejected".into())
    } else {
        InkboxError::Tunnel(format!("proxy connection failed: {message}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    const EDGE: &str = "https://edge.invalid";

    fn tls_config() -> rustls::ClientConfig {
        let _ = rustls::crypto::ring::default_provider().install_default();
        rustls::ClientConfig::builder()
            .with_root_certificates(rustls::RootCertStore::empty())
            .with_no_client_auth()
    }

    #[test]
    fn only_explicit_bypass_or_absent_proxy_dials_directly() {
        let dst = EDGE.parse().unwrap();
        let url = "https://user:p%40ss@proxy.invalid:8443";
        assert!(route(&dst, "", "").unwrap().is_none());
        let bare = route(&dst, "proxy.invalid:443", "").unwrap().unwrap();
        assert_eq!(bare.uri(), "http://proxy.invalid:443/");
        assert!(route(&dst, url, "other.test,.invalid").unwrap().is_none());
        let proxy = route(&dst, url, "other.test").unwrap().unwrap();
        assert_eq!(proxy.uri(), "https://proxy.invalid:8443/");
        assert_eq!(proxy.basic_auth().unwrap(), "Basic dXNlcjpwQHNz");
        assert!(route(&dst, "ftp://invalid", "").is_err());
        assert!(route(&dst, "http://bad host", "").is_err());
        assert!(route(&dst, "http://proxy:bad", "").is_err());
    }

    #[tokio::test]
    async fn authenticated_connect_and_rejection() {
        for status in [200, 407] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            let dst = EDGE.parse().unwrap();
            let proxy = route(&dst, &format!("http://user:p%40ss@{addr}"), "")
                .unwrap()
                .unwrap();
            let server = tokio::spawn(async move {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                while !request.ends_with(b"\r\n\r\n") {
                    request.push(stream.read_u8().await.unwrap());
                }
                let request = String::from_utf8(request).unwrap();
                assert!(request.starts_with("CONNECT edge.invalid:443 HTTP/1.1\r\n"));
                assert!(request.contains("Proxy-Authorization: Basic dXNlcjpwQHNz\r\n"));
                stream
                    .write_all(format!("HTTP/1.1 {status} Response\r\n\r\n").as_bytes())
                    .await
                    .unwrap();
                if status == 200 {
                    assert_eq!(stream.read_u8().await.unwrap(), 42);
                }
            });
            let result = via_proxy(dst, proxy, tls_config()).await;
            if status == 200 {
                result.unwrap().write_u8(42).await.unwrap();
            } else {
                assert!(
                    matches!(result,Err(InkboxError::Tunnel(m)) if m.starts_with("tunnel-proxy:"))
                );
            }
            server.await.unwrap();
        }
    }

    #[tokio::test]
    async fn socks5_auth_and_remote_dns() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let dst = EDGE.parse().unwrap();
        let proxy = route(&dst, &format!("socks5h://user:p%40ss@{addr}"), "")
            .unwrap()
            .unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            for (expected, reply) in [
                (&b"\x05\x01\x02"[..], &b"\x05\x02"[..]),
                (b"\x01\x04user\x04p@ss", b"\x01\x00"),
                (
                    b"\x05\x01\x00\x03\x0cedge.invalid\x01\xbb",
                    b"\x05\x00\x00\x01\x7f\x00\x00\x01\x01\xbb",
                ),
            ] {
                let mut buf = vec![0; expected.len()];
                stream.read_exact(&mut buf).await.unwrap();
                assert_eq!(buf, expected);
                stream.write_all(reply).await.unwrap();
            }
        });
        let result = via_proxy(dst, proxy, tls_config()).await;
        server.await.unwrap();
        result.unwrap();
    }
}
