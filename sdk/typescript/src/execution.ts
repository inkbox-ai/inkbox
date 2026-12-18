/** Correspondence permissions for schedules and inbound sources. */
export interface ExecutionGrant {
  contacts: string[];
  addresses: string[];
  operations: ("read" | "send")[];
  reviewed_addresses?: string[] | null;
}

export function validateIds(values: unknown): asserts values is string[] {
  if (!Array.isArray(values) || Array.from(values).some(v => typeof v !== "string" || !v || v.trim() !== v || /[\x00-\x1f\x7f-\x9f\uD800-\uDFFF]/u.test(v))
      || values.length !== new Set(values).size) {
    throw new TypeError("Expected a list of distinct, nonempty strings");
  }
}

export function validateGrant(grant: ExecutionGrant): void {
  if (!grant || typeof grant !== "object"
      || Reflect.ownKeys(grant).filter(key => key !== "reviewed_addresses").length !== 3
      || !["contacts", "addresses", "operations"].every(key => Object.hasOwn(grant, key))) {
    throw new TypeError("Expected contacts, addresses and operations");
  }
  validateIds(grant.contacts);
  validateIds(grant.addresses);
  validateIds(grant.operations);
  const reviewed = grant.reviewed_addresses;
  if (reviewed != null) {
    validateIds(reviewed);
    if (reviewed.length > 500 || reviewed.some(address => Array.from(address).length > 320)) {
      throw new TypeError("Expected at most 500 reviewed addresses of up to 320 characters each");
    }
  }
  if (grant.operations.some(op => op !== "read" && op !== "send")
      || !!grant.operations.length !== !!(grant.contacts.length || grant.addresses.length)) {
    throw new TypeError("Select destinations and read or send operations, or leave all lists empty");
  }
}
