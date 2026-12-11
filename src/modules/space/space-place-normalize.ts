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
export function candidateDisplayAddress({
  address,
  category,
  externalPlaceId,
  name,
}: PlaceIdentityFields & {
  category: string | null;
  externalPlaceId: string | null;
}): string {
  const stationCategory = category?.trim();
  if (
    externalPlaceId?.startsWith('public-station:') ||
    stationCategory === '지하철역' ||
    stationCategory === '기차역' ||
    (!stationCategory && /역(?:\s+[1-9]호선)?$/.test(name.trim()))
  ) {
    return address;
  }

  const tokens = address.trim().split(/\s+/);
  const hasProvince =
    /^(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)$|(?:특별시|광역시|특별자치시|도)$/.test(
      tokens[0],
    );
  const districtIndex = hasProvince ? 1 : 0;
  const district = tokens[districtIndex];
  if (!district || !/^[가-힣]+[시군구]$/.test(district)) return address;

  const districts = [district];
  let localityIndex = districtIndex + 1;
  if (
    districts[0].endsWith('시') &&
    /^[가-힣]+구$/.test(tokens[localityIndex] ?? '')
  ) {
    districts.push(tokens[localityIndex++]);
  }

  const localityPattern = /^[가-힣·]+(?:[동읍면]|[0-9]+가)$/;
  const locality = tokens[localityIndex];
  if (locality && localityPattern.test(locality)) {
    return [...districts, locality].join(' ');
  }

  const reference = address.match(/\(([^()]*)\)\s*$/)?.[1];
  const referenceLocality = reference?.split(',')[0]?.trim();
  return referenceLocality && localityPattern.test(referenceLocality)
    ? [...districts, referenceLocality].join(' ')
    : address;
}
