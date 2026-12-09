// AccInfo 응답 형식(2026-12-01 실측)을 따라 만든 테스트용 XML.
// 좌표는 서울시청(37.5663, 126.9779)과 강남역(37.4979, 127.0276)을 EPSG:5181로 바꾼 값이다.

export const CITY_HALL_TM = { x: '198047.53', y: '451862.83' };
export const GANGNAM_TM = { x: '202440.61', y: '444271.41' };

interface FixtureRow {
  accId: string;
  occrDate: string;
  occrTime: string;
  expClrDate?: string;
  expClrTime?: string;
  accType: string;
  accDtype: string;
  x: string;
  y: string;
  accInfo: string;
}

export function accInfoRowXml(row: FixtureRow): string {
  return `<row>
<acc_id>${row.accId}</acc_id>
<occr_date>${row.occrDate}</occr_date>
<occr_time>${row.occrTime}</occr_time>
<exp_clr_date>${row.expClrDate ?? ''}</exp_clr_date>
<exp_clr_time>${row.expClrTime ?? ''}</exp_clr_time>
<acc_type>${row.accType}</acc_type>
<acc_dtype>${row.accDtype}</acc_dtype>
<link_id>1220000100</link_id>
<grs80tm_x>${row.x}</grs80tm_x>
<grs80tm_y>${row.y}</grs80tm_y>
<acc_info>${row.accInfo}</acc_info>
<acc_road_code>0</acc_road_code>
</row>`;
}

export function accInfoXml(rows: string[], totalCount = rows.length): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<AccInfo>
<list_total_count>${totalCount}</list_total_count>
<RESULT>
<CODE>INFO-000</CODE>
<MESSAGE>정상 처리되었습니다</MESSAGE>
</RESULT>
${rows.join('\n')}
</AccInfo>`;
}

export const NO_DATA_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<RESULT>
<CODE>INFO-200</CODE>
<MESSAGE>해당하는 데이터가 없습니다.</MESSAGE>
</RESULT>`;

export const INVALID_KEY_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<RESULT>
<CODE>INFO-100</CODE>
<MESSAGE>인증키가 유효하지 않습니다.</MESSAGE>
</RESULT>`;

/** 사고(HHMM 시간), 장기 공사(HHMMSS 시간), 모르는 코드 + 집회 문장, 좌표 없음 4건. */
export const SAMPLE_ROWS = {
  accident: accInfoRowXml({
    accId: '981200',
    occrDate: '20261201',
    occrTime: '0930',
    expClrDate: '20261201',
    expClrTime: '1130',
    accType: 'A01',
    accDtype: '01B01',
    x: CITY_HALL_TM.x,
    y: CITY_HALL_TM.y,
    accInfo: '세종대로 시청앞 교차로   추돌사고로 1개 차로 통제',
  }),
  longConstruction: accInfoRowXml({
    accId: '975511',
    occrDate: '20261120',
    occrTime: '093000',
    expClrDate: '20300531',
    expClrTime: '180000',
    accType: 'A04',
    accDtype: '04B01',
    x: GANGNAM_TM.x,
    y: GANGNAM_TM.y,
    accInfo: '강남대로 하수관 공사로 부분 통제',
  }),
  unknownCodeRally: accInfoRowXml({
    accId: '981345',
    occrDate: '20261201',
    occrTime: '0800',
    accType: 'A99',
    accDtype: '99B99',
    x: CITY_HALL_TM.x,
    y: CITY_HALL_TM.y,
    accInfo: '광화문 일대 집회로 버스 우회 운행',
  }),
  noCoordinate: accInfoRowXml({
    accId: '981400',
    occrDate: '20261201',
    occrTime: '0900',
    accType: 'A02',
    accDtype: '02B01',
    x: '0',
    y: '0',
    accInfo: '차량 고장',
  }),
};
