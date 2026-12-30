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

export const CANDIDATE_CATEGORY_GROUPS = [
  'STATION',
  'FOOD',
  'CAFE',
  'BAR',
  'PLAY',
] as const;

export type CandidateCategoryGroup = (typeof CANDIDATE_CATEGORY_GROUPS)[number];

// 소상공인 카탈로그 원본 업종과 카카오 검색 카테고리를 배지용 5분류로 묶는다.
const CATEGORY_GROUP_RULES: ReadonlyArray<
  readonly [CandidateCategoryGroup, RegExp]
> = [
  ['STATION', /지하철|전철|기차역/],
  ['BAR', /주점|술집|호프|와인|생맥주|이자카야|포차|칵테일|막걸리/],
  ['CAFE', /카페|커피|디저트|제과|빵|도넛|떡|한과|아이스크림|빙수|찻집/],
  [
    'FOOD',
    /음식|식당|한식|한정식|백반|양식|중식|중국집|일식|분식|김밥|만두|고기|구이|찜|치킨|국\/|탕|찌개|피자|국수|칼국수|횟집|해산물|베트남|곱창|전골|족발|보쌈|버거|마라탕|훠궈|토스트|샌드위치|샐러드|냉면|밀면|파스타|스테이크|뷔페|전\/부침개|동남아|패밀리레스토랑|복 요리|돈가스|초밥|덮밥|면 요리|아시안|패스트푸드|도시락/,
  ],
  [
    'PLAY',
    /공원|정원|산책|전시|미술|박물관|영화|보드게임|서점|도서관|스포츠|체육|오락|레저|캠핑|등산|팝업|쇼핑|백화점|관광|문화|노래방|PC방|볼링|당구|만화|체험|방탈출/,
  ],
];

const EXCLUDED_CATEGORY_PATTERN = /소매업|할인점/;

export function candidateCategoryGroup(
  category: string | null,
): CandidateCategoryGroup | null {
  const normalized = category?.trim();
  if (!normalized || EXCLUDED_CATEGORY_PATTERN.test(normalized)) return null;

  for (const [group, pattern] of CATEGORY_GROUP_RULES) {
    if (pattern.test(normalized)) return group;
  }
  return null;
}
