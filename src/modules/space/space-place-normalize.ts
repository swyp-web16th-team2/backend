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

// 지번 주소 또는 도로명 주소의 법정동 참고 항목에서 표시할 지역을 얻는다.
export function candidateDisplayAddress(address: string): string | null {
  const match = address.trim().match(/(?:^|\s)([가-힣]+구)(?:\s+(.*))?$/);
  if (!match) return null;

  const localityPattern = /^[가-힣·]+(?:동|[0-9]+가)$/;
  const following = match[2] ?? '';
  const locality = following.split(/\s+/)[0];
  if (localityPattern.test(locality)) return `${match[1]} ${locality}`;

  const reference = following.match(/\(([^()]*)\)\s*$/)?.[1];
  const referenceLocality = reference?.split(',')[0]?.trim();
  return referenceLocality && localityPattern.test(referenceLocality)
    ? `${match[1]} ${referenceLocality}`
    : null;
}
