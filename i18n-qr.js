/* i18n-qr.js — 카페 QR(qr.html) 화면 문구의 영·일 번역
 *
 * qr.html은 2026-12-09 이전까지 언어 사전을 읽지 않아 KO/EN/JA 단추가 없었습니다.
 * 상단 헤더의 언어 단추를 되살리면서, 이 화면에만 있는 문구를 같은 방식
 * ("한국어": "English||日本語")으로 더합니다. 사전에 없는 문장은 한국어 그대로 남습니다.
 */
window.CI_I18N = window.CI_I18N || {};
(function () {
  "use strict";
  var T = {
    /* 히어로 */
    "산지·농장 페이지로 바로 가는 QR을 로고와 색으로 꾸며 인쇄용으로 내려받으세요. 고객에게 건네는 봉투·메뉴판·테이블 텐트에 붙이기 좋습니다.":
      "Decorate a QR code that opens an origin or farm page with your logo and colors, then download it for print. It works well on bags, menus and table tents.||産地・農園ページへ直接つながるQRを、ロゴと色で飾って印刷用にダウンロードできます。お客様にお渡しする袋・メニュー・テーブルテントに貼るのに向いています。",

    /* 매장 설정 기억 */
    "기본값으로": "Reset||初期値に戻す",
    "저장한 매장 설정을 지우고 기본값으로": "Clear the saved shop settings and start over||保存した店舗設定を消して初期値に戻す",

    /* 0. 프리셋 */
    "QR 코드 커스텀": "Customize your QR||QRコードをカスタマイズ",
    "인쇄 용도 고르기": "Choose a print preset||印刷用途を選ぶ",
    "봉투 스티커용": "Bag stickers||袋シール用",
    "2~3cm · 진한 도트": "2–3 cm · bold dots||2〜3cm・濃いドット",
    "테이블 텐트·메뉴판용": "Table tents · menus||テーブルテント・メニュー用",
    "8cm 이상 · 로고 + 캡션": "8 cm or more · logo + caption||8cm以上・ロゴ＋キャプション",
    "인스타·웹 공유용": "Instagram · web||インスタ・ウェブ共有用",
    "정사각 PNG · 테라코타": "Square PNG · terracotta||正方形PNG・テラコッタ",
    "인쇄 용도별 프리셋": "Print presets||印刷用途別プリセット",

    /* 1. 로고 */
    "로고 업로드": "Upload a logo||ロゴをアップロード",
    "PNG · SVG 로고를 올려 주세요": "Upload a PNG or SVG logo||PNG・SVGのロゴを選んでください",
    "로고 이미지 올리기 (PNG 또는 SVG)": "Upload a logo image (PNG or SVG)||ロゴ画像をアップロード（PNGまたはSVG）",
    "로고 이미지 파일 선택": "Choose a logo image file||ロゴ画像ファイルを選択",
    "올린 로고 지우기": "Remove the uploaded logo||アップロードしたロゴを消す",
    "로고 지우기": "Remove logo||ロゴを消す",
    "올린 로고 미리보기": "Preview of the uploaded logo||アップロードしたロゴのプレビュー",
    "로고 크기": "Logo size||ロゴの大きさ",
    "로고 크기 (%)": "Logo size (%)||ロゴの大きさ（%）",

    /* 2. 스타일 */
    "QR 스타일": "QR style||QRスタイル",
    "QR 패턴 스타일": "QR pattern style||QRパターンのスタイル",
    "라운드 도트": "Round dots||丸いドット",
    "클래식 사각": "Classic squares||クラシック四角",
    "부드러운 마커": "Soft markers||やわらかいマーカー",

    /* 3. 컬러 */
    "컬러 & 배경": "Colors & background||カラーと背景",
    "기본 블랙": "Classic black||クラシックブラック",
    "테라코타": "Terracotta||テラコッタ",
    "크림 페이퍼": "Cream paper||クリームペーパー",
    "포레스트": "Forest||フォレスト",
    "다크 반전": "Dark inverted||ダーク反転",
    "색 반전": "Invert colors||色を反転",
    "도트 색과 배경 색 맞바꾸기": "Swap dot and background colors||ドットと背景の色を入れ替える",
    "도트 색상": "Dot color||ドットの色",
    "배경 색상": "Background color||背景色",
    "배경 투명화": "Transparent background||背景を透明に",
    "도트 색상 16진수": "Dot color hex||ドットの色（16進）",
    "배경 색상 16진수": "Background color hex||背景色（16進）",
    "추천 배색 세트 (도트+배경 한 번에)": "Recommended color sets (dots + background at once)||おすすめ配色セット（ドットと背景を一度に）",
    "도트 추천 색": "Suggested dot colors||ドットのおすすめ色",
    "배경 추천 색": "Suggested background colors||背景のおすすめ色",
    "인쇄 전 휴대폰 카메라로 한 번 찍어 보면 더 안전해요.":
      "Before printing, scan it once with your phone camera.||印刷前にスマホのカメラで一度読み取っておくと安心です。",
    "흰색 기준 명암비": "Contrast against white||白を基準にしたコントラスト",

    /* 4. 캡션 · 링크 */
    "하단 캡션": "Footer caption||下部キャプション",
    "하단 캡션 문구": "Footer caption text||下部キャプションの文面",
    "캡션": "Caption||キャプション",
    "대상 링크": "Destination link||リンク先",
    "산지 · 농장 검색": "Search origin · farm||産地・農園を検索",
    "링크 주소": "Link URL||リンクURL",
    "매장명": "Shop name||店名",
    "로고 삽입으로 오류 복원(Level H)이 자동 적용되었습니다.":
      "Adding a logo switches error correction to Level H.||ロゴを入れると誤り訂正がレベルHに自動で切り替わります。",

    /* 오른쪽 미리보기 */
    "실시간 미리보기": "Live preview||リアルタイムプレビュー",
    "QR 코드 미리보기": "QR preview||QRコードのプレビュー",
    "만든 QR 코드 미리보기": "Preview of your QR code||作成したQRコードのプレビュー",
    "⚠ 스캔 주의": "⚠ Scan check||⚠ 読み取り注意",
    "⚠ 반전 QR": "⚠ Inverted QR||⚠ 反転QR",
    "PNG 다운로드": "Download PNG||PNGをダウンロード",
    "SVG 다운로드": "Download SVG||SVGをダウンロード",
    "QR에 담기는 주소": "Address in the QR||QRに入るアドレス",
    "오류 복원 Level M · PNG 1600×1824px · SVG 벡터":
      "Error correction Level M · PNG 1600×1824 px · SVG vector||誤り訂正レベルM・PNG 1600×1824px・SVGベクター",

    /* 아래 도움말 */
    "인쇄 전에 확인해 주세요": "Check before printing||印刷前の確認",
    "스캔 테스트": "Scan test||読み取りテスト",
    "인쇄하기 전에 휴대폰 카메라로 미리보기를 한 번 찍어 보세요. 스티커·봉투처럼 작게 붙일 때는 2cm 이상으로 인쇄하는 편이 안전합니다.":
      "Before printing, point your phone camera at the preview once. For small stickers and bags, print the code at least 2 cm wide.||印刷前に、スマホのカメラでプレビューを一度読み取ってみてください。シールや袋など小さく貼る場合は2cm以上で印刷すると安全です。",
    "로고와 오류 복원": "Logo & error correction||ロゴと誤り訂正",
    "로고를 넣으면 오류 복원이 Level H(30%)로 자동 전환됩니다. 로고가 클수록 가려지는 영역이 늘어나므로 25%를 넘기지 않도록 막아 두었습니다.":
      "Adding a logo switches error correction to Level H (30%). The larger the logo, the more of the code it covers, so we keep it at or below 25%.||ロゴを入れると誤り訂正がレベルH（30%）に自動で切り替わります。ロゴが大きいほど隠れる部分が増えるため、25%を超えないようにしています。",
    "투명 PNG·SVG는 크라프트지·컬러 용지에 얹을 때 씁니다. 배경이 어두운 종이라면 도트를 밝게 바꾸고 반드시 스캔을 확인하세요.":
      "Transparent PNG and SVG are for kraft and colored paper. On dark paper, switch the dots to a light color and always test the scan.||透明なPNG・SVGはクラフト紙や色紙に載せるときに使います。暗い紙ならドットを明るい色に変え、必ず読み取りを確認してください。",
    "개인정보": "Privacy||プライバシー",
    "투명 배경": "Transparent background||透明な背景",
    "올린 로고와 링크는 브라우저 안에서만 QR로 만들어지고 어디로도 전송되지 않습니다. 마지막에 쓴 매장 설정(로고·색·매장명)은 다음 방문에 되살리도록 이 브라우저에만 저장되며,":
      "Your logo and link are turned into a QR code only inside this browser and never sent anywhere. The last shop settings (logo, colors, shop name) are saved only in this browser so they come back next time, and||アップロードしたロゴとリンクはブラウザ内だけでQRコードになり、どこにも送信されません。最後に使った店舗設定（ロゴ・色・店名）は次回に備えてこのブラウザにのみ保存され、",
    "를 누르면 바로 지워집니다.": "Reset clears them right away.||を押すとすぐに消えます。",

    /* 하단·상단 공용 메뉴 낱말 */
    "칼럼": "Columns||コラム",
    "크럼블로스터스": "Krumble Roasters||クランブルロースターズ",
    "이용약관": "Terms of use||利用規約",
    "문의": "Contact||お問い合わせ",

    /* 동적 문구 (명암비 배지 등) */
    "명암비 확인 중…": "Checking contrast…||コントラストを確認中…",
    "매장명을 넣으면 이 QR을 찍은 손님 화면에 ‘": "When you add a shop name, guests who scan this QR see ‘||店名を入れると、このQRを読み取ったお客様の画面に「",
    "에서 소개하는 농장입니다’ 안내가 함께 보입니다.": " presents this farm.’||の紹介農園です」と表示されます。"
  };

  /* 태그가 섞인 문장 (열쇠 = 태그를 뺀 글자 전체) */
  var H = {
    "매장 설정을 기억합니다. 마지막 로고·색·매장명은 이 브라우저에만 저장돼요.":
      "<b>We remember your shop settings.</b> The last logo, colors and shop name are saved only in this browser.||<b>店舗設定を保存します。</b>最後に使ったロゴ・色・店名はこのブラウザにのみ保存されます。"
  };

  /* placeholder · title · aria-label */
  var A = {
    "예: 크럼블로스터스": "e.g. Krumble Roasters||例：クランブルロースターズ",
    "예: 에티오피아 첼베사": "e.g. Ethiopia Chelbesa||例：エチオピア・チェルベサ",
    "예: 첼베사, 케라모, 에티오피아": "e.g. Chelbesa, Keramo, Ethiopia||例：チェルベサ、ケラモ、エチオピア",
    "산지·농장 검색": "Search origin · farm||産地・農園を検索",
    "저장한 매장 설정을 지우고 기본값으로": "Clear the saved shop settings and start over||保存した店舗設定を消して初期値に戻す"
  };

  function merge(target, add) {
    Object.keys(add || {}).forEach(function (k) {
      if (!(k in target)) target[k] = add[k];
    });
    return target;
  }

  /* 숫자가 끼는 문장 틀: "{}"는 무엇이든, "{#}"는 숫자만 */
  var TEMPL = [
    "스캔 잘 됨 (명암비 {#}:1)||Scan-ready (contrast {#}:1)||読み取り良好（コントラスト{#}:1）",
    "대비가 낮아 스캔이 어려울 수 있어요 ({#}:1)||Low contrast — some cameras may struggle ({#}:1)||コントラストが低く、読み取りにくい場合があります（{#}:1）",
    "대비가 너무 낮아 스캔이 거의 안 돼요 ({#}:1)||Contrast too low — most cameras will fail ({#}:1)||コントラストが低すぎて、ほとんど読み取れません（{#}:1）",
    "흰색 기준 명암비 {#}:1 — 밝은 종이에 쓸 때는 도트를 더 진하게 하세요.||Contrast against white {#}:1 — use darker dots on light paper.||白基準のコントラスト{#}:1 — 明るい紙にはもっと濃いドットを使ってください。",
    "도트와 배경을 확실히 다른 색으로 골라 주세요.||Pick clearly different dot and background colors.||ドットと背景をはっきり違う色にしてください。"
  ];

  var D = window.CI_I18N;
  D.text = merge(D.text || {}, T);
  D.html = merge(D.html || {}, H);
  D.attr = merge(D.attr || {}, A);
  D.templ = (D.templ || []).concat(TEMPL);
})();
