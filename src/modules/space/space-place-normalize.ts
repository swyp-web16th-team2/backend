export function normalizePlaceText(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

export interface PlaceIdentityFields {
  name: string;
  address: string;
}

export function areSamePlaceIdentity(
  a: PlaceIdentityFields,
  b: PlaceIdentityFields,
): boolean {
  return (
    normalizePlaceText(a.name) === normalizePlaceText(b.name) &&
    normalizePlaceText(a.address) === normalizePlaceText(b.address)
  );
}
