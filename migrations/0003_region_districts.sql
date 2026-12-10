-- 0003_region_districts.sql — 커피행사달력 지역 구분을 권역으로 통일
--   2026-12-10: '서울 성수·동북 / 서울 마포·서대문 / 서울 종로·용산 / 서울 강남·서초 /
--   서울 서남·금천 / 경기·지방 / 온라인' 7종 → '서울 / 경기 / 강원 / 충청 / 전라 / 경상 /
--   제주 / 온라인' 8종. 이미 0002 로 들어간 행의 district 만 바꿉니다(행 추가·삭제 없음).
--   새로 만드는 DB는 0001 → 0002 → 0003 순서로 적용하면 됩니다.
-- 적용:  wrangler d1 execute oncoffeelog --remote --file migrations/0003_region_districts.sql

UPDATE coffee_events SET district = CASE id
  WHEN 'EVT-2026-0225-klac' THEN '서울'
  WHEN 'EVT-2026-0323-gcs' THEN '온라인'
  WHEN 'EVT-2026-0324-kctc26' THEN '경상'
  WHEN 'EVT-2026-0327-kcigs' THEN '경상'
  WHEN 'EVT-2026-0424-gca_ana' THEN '서울'
  WHEN 'EVT-2026-0515-gcbc' THEN '경상'
  WHEN 'EVT-2026-0515-gpcc' THEN '경상'
  WHEN 'EVT-2026-0601-krca_6' THEN '온라인'
  WHEN 'EVT-2026-0604-kcrc27' THEN '경기'
  WHEN 'EVT-2026-0606-allopen' THEN '온라인'
  WHEN 'EVT-2026-0801-wcc_award' THEN '경기'
  WHEN 'EVT-2026-0820-wbca_wbr' THEN '온라인'
  WHEN 'EVT-2026-0910-dcc' THEN '경상'
  WHEN 'EVT-2026-0910-gca_classic' THEN '경기'
  WHEN 'EVT-2026-0911-krca_9' THEN '온라인'
  WHEN 'EVT-2026-0918-oneccc' THEN '경기'
  WHEN 'EVT-2026-0919-kanu26' THEN '서울'
  WHEN 'EVT-2026-0919-wrl_l1' THEN '온라인'
  WHEN 'EVT-2026-0929-src_kr' THEN '서울'
  WHEN 'EVT-2026-1001-kctc27' THEN '경상'
  WHEN 'EVT-2026-1010-wcc_wcl' THEN '서울'
  WHEN 'EVT-2026-1011-wcc_wcr' THEN '서울'
  WHEN 'EVT-2026-1015-gca_onsite' THEN '서울'
  WHEN 'EVT-2026-1019-kcr' THEN '서울'
  WHEN 'EVT-2026-1024-heyblue' THEN '경기'
  WHEN 'EVT-2026-1025-wcc_wct' THEN '서울'
  WHEN 'EVT-2026-1029-asca_mor' THEN '경기'
  WHEN 'EVT-2026-1029-dctc' THEN '경상'
  WHEN 'EVT-2026-1029-dhc' THEN '경상'
  WHEN 'EVT-2026-1030-gca_ctc' THEN '경상'
  WHEN 'EVT-2026-1031-kac' THEN '서울'
  WHEN 'EVT-2026-1031-ubtd' THEN '경상'
  WHEN 'EVT-2026-1031-wcc_etc' THEN '경기'
  WHEN 'EVT-2026-1101-ultd' THEN '경상'
  WHEN 'EVT-2026-1111-kbrc27' THEN '서울'
  WHEN 'EVT-2026-1111-kcac' THEN '서울'
  WHEN 'EVT-2026-1111-knbc27' THEN '서울'
  WHEN 'EVT-2026-1111-mob' THEN '서울'
  WHEN 'EVT-2026-1111-src_global' THEN '서울'
  WHEN 'EVT-2026-1112-ikrc' THEN '서울'
  WHEN 'EVT-2026-1112-kbc' THEN '서울'
  WHEN 'EVT-2026-1113-moc' THEN '서울'
  WHEN 'EVT-2026-1114-ktcc' THEN '서울'
  WHEN 'EVT-2026-1118-para92' THEN '강원'
  WHEN 'EVT-2026-1126-wbca_wbb' THEN '온라인'
  WHEN 'EVT-2026-1126-wrl_l2' THEN '온라인'
  WHEN 'EVT-2026-1127-kbta_rwc' THEN '제주'
  WHEN 'EVT-2026-1208-wwoc' THEN '온라인'
  WHEN 'EVT-2026-1210-08ii92' THEN '서울'
  WHEN 'EVT-2026-1210-250mpl' THEN '경기'
  WHEN 'EVT-2026-1211-edrk9y' THEN '서울'
  WHEN 'EVT-2026-1215-asca_moc' THEN '온라인'
  WHEN 'EVT-2026-1215-f7b43p' THEN '서울'
  WHEN 'EVT-2026-1215-qdg7ku' THEN '경기'
  WHEN 'EVT-2026-1216-3j9vrg' THEN '서울'
  WHEN 'EVT-2026-1216-a2dolq' THEN '서울'
  WHEN 'EVT-2026-1216-gq1esq' THEN '서울'
  WHEN 'EVT-2026-1216-yrkyqy' THEN '서울'
  WHEN 'EVT-2026-1217-9j3w3m' THEN '서울'
  WHEN 'EVT-2026-1217-gefy3r' THEN '경상'
  WHEN 'EVT-2026-1217-y6mais' THEN '경상'
  WHEN 'EVT-2026-1218-dgn2lc' THEN '경상'
  WHEN 'EVT-2026-1218-i1k5il' THEN '서울'
  WHEN 'EVT-2026-1218-krca_final' THEN '경상'
  WHEN 'EVT-2026-1219-cup1' THEN '서울'
  WHEN 'EVT-2026-1219-tekqdk' THEN '경상'
  WHEN 'EVT-2026-1221-1tnylw' THEN '서울'
  WHEN 'EVT-2026-1221-9ebbw2' THEN '경상'
  WHEN 'EVT-2026-1222-nfa0w3' THEN '경상'
  WHEN 'EVT-2026-1226-cup1' THEN '서울'
  WHEN 'EVT-2026-1228-uvikup' THEN '서울'
  WHEN 'EVT-2026-1230-zhvbhg' THEN '경기'
  WHEN 'EVT-2027-0101-krca_1' THEN '온라인'
  WHEN 'EVT-2027-0114-wrl_l3' THEN '온라인'
  WHEN 'EVT-2027-0217-wrl_final' THEN '서울'
  ELSE district END
WHERE id IN (
  'EVT-2026-0225-klac', 'EVT-2026-0323-gcs', 'EVT-2026-0324-kctc26',
  'EVT-2026-0327-kcigs', 'EVT-2026-0424-gca_ana', 'EVT-2026-0515-gcbc',
  'EVT-2026-0515-gpcc', 'EVT-2026-0601-krca_6', 'EVT-2026-0604-kcrc27',
  'EVT-2026-0606-allopen', 'EVT-2026-0801-wcc_award', 'EVT-2026-0820-wbca_wbr',
  'EVT-2026-0910-dcc', 'EVT-2026-0910-gca_classic', 'EVT-2026-0911-krca_9',
  'EVT-2026-0918-oneccc', 'EVT-2026-0919-kanu26', 'EVT-2026-0919-wrl_l1',
  'EVT-2026-0929-src_kr', 'EVT-2026-1001-kctc27', 'EVT-2026-1010-wcc_wcl',
  'EVT-2026-1011-wcc_wcr', 'EVT-2026-1015-gca_onsite', 'EVT-2026-1019-kcr',
  'EVT-2026-1024-heyblue', 'EVT-2026-1025-wcc_wct', 'EVT-2026-1029-asca_mor',
  'EVT-2026-1029-dctc', 'EVT-2026-1029-dhc', 'EVT-2026-1030-gca_ctc',
  'EVT-2026-1031-kac', 'EVT-2026-1031-ubtd', 'EVT-2026-1031-wcc_etc',
  'EVT-2026-1101-ultd', 'EVT-2026-1111-kbrc27', 'EVT-2026-1111-kcac',
  'EVT-2026-1111-knbc27', 'EVT-2026-1111-mob', 'EVT-2026-1111-src_global',
  'EVT-2026-1112-ikrc', 'EVT-2026-1112-kbc', 'EVT-2026-1113-moc',
  'EVT-2026-1114-ktcc', 'EVT-2026-1118-para92', 'EVT-2026-1126-wbca_wbb',
  'EVT-2026-1126-wrl_l2', 'EVT-2026-1127-kbta_rwc', 'EVT-2026-1208-wwoc',
  'EVT-2026-1210-08ii92', 'EVT-2026-1210-250mpl', 'EVT-2026-1211-edrk9y',
  'EVT-2026-1215-asca_moc', 'EVT-2026-1215-f7b43p', 'EVT-2026-1215-qdg7ku',
  'EVT-2026-1216-3j9vrg', 'EVT-2026-1216-a2dolq', 'EVT-2026-1216-gq1esq',
  'EVT-2026-1216-yrkyqy', 'EVT-2026-1217-9j3w3m', 'EVT-2026-1217-gefy3r',
  'EVT-2026-1217-y6mais', 'EVT-2026-1218-dgn2lc', 'EVT-2026-1218-i1k5il',
  'EVT-2026-1218-krca_final', 'EVT-2026-1219-cup1', 'EVT-2026-1219-tekqdk',
  'EVT-2026-1221-1tnylw', 'EVT-2026-1221-9ebbw2', 'EVT-2026-1222-nfa0w3',
  'EVT-2026-1226-cup1', 'EVT-2026-1228-uvikup', 'EVT-2026-1230-zhvbhg',
  'EVT-2027-0101-krca_1', 'EVT-2027-0114-wrl_l3', 'EVT-2027-0217-wrl_final'
);
