import type { Locale, LocalizedText, MalaysiaState, Town, TownStatus } from "@/types/hitown";

/**
 * Starter Malaysian States (13) & Federal Territories (3) plus Starter 74-Town Registry.
 *
 * PROVENANCE & LICENSING:
 * - Original hand-authored starter dataset created specifically for Hi!Town using only
 *   public factual administrative names (13 Malaysian states + 3 Federal Territories),
 *   standard 3-letter/ISO 3166-2:MY state codes, Pos Malaysia 5-digit postcode prefixes,
 *   and approximate city/town center coordinates.
 * - No third-party copyrighted or copyleft geospatial databases (such as GeoNames or
 *   OpenStreetMap dumps) were imported. Licensed as part of this repository.
 *
 * SCOPE & AUTHORITATIVE OVERRIDE:
 * - Treat this 74-town dataset strictly as a NON-EXHAUSTIVE STARTER REGISTRY used only
 *   before Niaga AI's authoritative `GET /v1/hitown/marketplace-config` (HT-M01) is live,
 *   or as baseline town metadata enriched by HT-M01.
 * - Once authoritative Niaga AI marketplace configuration is live, HT-M01 controls town
 *   activation/suspension statuses, additional Malaysian towns/postcodes, and dynamic
 *   marketplace categories without requiring a frontend redeploy.
 */

export const STARTER_TOWN_DATASET_META = {
  kind: "starter_registry_non_exhaustive",
  stateCount: 13,
  federalTerritoryCount: 3,
  townCount: 74,
  source: "Original hand-authored Hi!Town starter registry (factual administrative names, postal prefixes, approximate centers)",
  license: "Project-owned original data (no third-party GeoNames/OSM imports)",
} as const;

/** ISO 3166-2:MY numeric state codes mapped to Hi!Town 3-letter Malaysian state codes */
export const ISO_3166_2_MY_TO_STATE_CODE: Record<string, string> = {
  "MY-01": "JHR",
  "MY-02": "KDH",
  "MY-03": "KTN",
  "MY-04": "MLK",
  "MY-05": "NSN",
  "MY-06": "PHG",
  "MY-07": "PNG",
  "MY-08": "PRK",
  "MY-09": "PLS",
  "MY-10": "SGR",
  "MY-11": "TRG",
  "MY-12": "SBH",
  "MY-13": "SWK",
  "MY-14": "KUL",
  "MY-15": "LBN",
  "MY-16": "PJY",
};

export const MALAYSIA_STATES: MalaysiaState[] = [
  {
    code: "JHR",
    slug: "johor",
    name: { en: "Johor", bm: "Johor", zh: "柔佛" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 1,
  },
  {
    code: "KDH",
    slug: "kedah",
    name: { en: "Kedah", bm: "Kedah", zh: "吉打" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 2,
  },
  {
    code: "KTN",
    slug: "kelantan",
    name: { en: "Kelantan", bm: "Kelantan", zh: "吉兰丹" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 3,
  },
  {
    code: "MLK",
    slug: "melaka",
    name: { en: "Melaka", bm: "Melaka", zh: "马六甲" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 4,
  },
  {
    code: "NSN",
    slug: "negeri_sembilan",
    name: { en: "Negeri Sembilan", bm: "Negeri Sembilan", zh: "森美兰" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 5,
  },
  {
    code: "PHG",
    slug: "pahang",
    name: { en: "Pahang", bm: "Pahang", zh: "彭亨" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 6,
  },
  {
    code: "PRK",
    slug: "perak",
    name: { en: "Perak", bm: "Perak", zh: "霹雳" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 7,
  },
  {
    code: "PLS",
    slug: "perlis",
    name: { en: "Perlis", bm: "Perlis", zh: "玻璃市" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 8,
  },
  {
    code: "PNG",
    slug: "pulau_pinang",
    name: { en: "Pulau Pinang", bm: "Pulau Pinang", zh: "槟城" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 9,
  },
  {
    code: "SBH",
    slug: "sabah",
    name: { en: "Sabah", bm: "Sabah", zh: "沙巴" },
    region: "sabah_sarawak",
    is_federal_territory: false,
    sort_order: 10,
  },
  {
    code: "SWK",
    slug: "sarawak",
    name: { en: "Sarawak", bm: "Sarawak", zh: "砂拉越" },
    region: "sabah_sarawak",
    is_federal_territory: false,
    sort_order: 11,
  },
  {
    code: "SGR",
    slug: "selangor",
    name: { en: "Selangor", bm: "Selangor", zh: "雪兰莪" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 12,
  },
  {
    code: "TRG",
    slug: "terengganu",
    name: { en: "Terengganu", bm: "Terengganu", zh: "登嘉楼" },
    region: "peninsular",
    is_federal_territory: false,
    sort_order: 13,
  },
  {
    code: "KUL",
    slug: "kuala_lumpur",
    name: {
      en: "W.P. Kuala Lumpur",
      bm: "W.P. Kuala Lumpur",
      zh: "吉隆坡联邦直辖区",
    },
    region: "federal_territory",
    is_federal_territory: true,
    sort_order: 14,
  },
  {
    code: "LBN",
    slug: "labuan",
    name: { en: "W.P. Labuan", bm: "W.P. Labuan", zh: "纳闽联邦直辖区" },
    region: "federal_territory",
    is_federal_territory: true,
    sort_order: 15,
  },
  {
    code: "PJY",
    slug: "putrajaya",
    name: { en: "W.P. Putrajaya", bm: "W.P. Putrajaya", zh: "布城联邦直辖区" },
    region: "federal_territory",
    is_federal_territory: true,
    sort_order: 16,
  },
];

const STATE_BY_CODE = new Map<string, MalaysiaState>(
  MALAYSIA_STATES.map((s) => [s.code, s])
);

const STATE_BY_SLUG = new Map<string, MalaysiaState>(
  MALAYSIA_STATES.map((s) => [s.slug, s])
);

interface TownSeedInput {
  id: string;
  en: string;
  bm?: string;
  zh?: string;
  state_code: string;
  status?: TownStatus;
  postcodes: string[];
  lat: number;
  lng: number;
}

function makeTown(input: TownSeedInput, sortOrder: number): Town {
  const st = STATE_BY_CODE.get(input.state_code) || MALAYSIA_STATES[0];
  const status: TownStatus = input.status ?? "coming_soon";
  const name: LocalizedText = {
    en: input.en,
    bm: input.bm ?? input.en,
    zh: input.zh ?? input.en,
  };
  return {
    id: input.id,
    name,
    state: st.name.en,
    state_code: st.code,
    state_slug: st.slug,
    status,
    is_active: status === "active",
    is_coming_soon: status === "coming_soon",
    sort_order: sortOrder,
    postcodes: input.postcodes,
    center_lat: input.lat,
    center_lng: input.lng,
  };
}

const RAW_BASELINE_TOWNS: TownSeedInput[] = [
  // Johor (JHR) — Batu Pahat is the active flagship town by default
  {
    id: "batu_pahat",
    en: "Batu Pahat",
    zh: "峇株巴辖",
    state_code: "JHR",
    status: "active",
    postcodes: ["83000", "83010", "83020", "83030", "83040", "83050", "83100", "83200", "83300", "83400"],
    lat: 1.8548,
    lng: 102.9325,
  },
  {
    id: "yong_peng",
    en: "Yong Peng",
    zh: "永平",
    state_code: "JHR",
    postcodes: ["83700", "83710", "83720", "83730"],
    lat: 2.0136,
    lng: 103.0659,
  },
  {
    id: "kluang",
    en: "Kluang",
    zh: "居銮",
    state_code: "JHR",
    postcodes: ["86000", "86100", "86200"],
    lat: 2.0301,
    lng: 103.3185,
  },
  {
    id: "muar",
    en: "Muar",
    zh: "麻坡",
    state_code: "JHR",
    postcodes: ["84000", "84150", "84200", "84300"],
    lat: 2.0442,
    lng: 102.5689,
  },
  {
    id: "johor_bahru",
    en: "Johor Bahru",
    zh: "新山",
    state_code: "JHR",
    postcodes: ["80000", "80100", "80200", "80300", "80400", "81100", "81200"],
    lat: 1.4927,
    lng: 103.7414,
  },
  {
    id: "skudai",
    en: "Skudai",
    zh: "士姑来",
    state_code: "JHR",
    postcodes: ["81300", "81310"],
    lat: 1.5374,
    lng: 103.6578,
  },
  {
    id: "kulai",
    en: "Kulai",
    zh: "古来",
    state_code: "JHR",
    postcodes: ["81000", "81020", "81030"],
    lat: 1.6561,
    lng: 103.6032,
  },
  {
    id: "pasir_gudang",
    en: "Pasir Gudang",
    zh: "巴西古当",
    state_code: "JHR",
    postcodes: ["81700", "81750"],
    lat: 1.4703,
    lng: 103.903,
  },
  {
    id: "segamat",
    en: "Segamat",
    zh: "昔加末",
    state_code: "JHR",
    postcodes: ["85000", "85100", "85200"],
    lat: 2.5148,
    lng: 102.8158,
  },
  {
    id: "pontian",
    en: "Pontian",
    zh: "笨珍",
    state_code: "JHR",
    postcodes: ["82000", "82100", "82200"],
    lat: 1.4866,
    lng: 103.3896,
  },
  {
    id: "kota_tinggi",
    en: "Kota Tinggi",
    zh: "哥打丁宜",
    state_code: "JHR",
    postcodes: ["81900", "81920"],
    lat: 1.7381,
    lng: 103.8999,
  },
  {
    id: "mersing",
    en: "Mersing",
    zh: "丰盛港",
    state_code: "JHR",
    postcodes: ["86800", "86810"],
    lat: 2.4312,
    lng: 103.8405,
  },

  // Kedah (KDH)
  {
    id: "alor_setar",
    en: "Alor Setar",
    zh: "亚罗士打",
    state_code: "KDH",
    postcodes: ["05000", "05100", "05150", "05200", "05300", "05400"],
    lat: 6.1248,
    lng: 100.3678,
  },
  {
    id: "sungai_petani",
    en: "Sungai Petani",
    zh: "双溪大年",
    state_code: "KDH",
    postcodes: ["08000", "08010"],
    lat: 5.647,
    lng: 100.4877,
  },
  {
    id: "kulim",
    en: "Kulim",
    zh: "居林",
    state_code: "KDH",
    postcodes: ["09000", "09010", "09090"],
    lat: 5.365,
    lng: 100.5618,
  },
  {
    id: "langkawi",
    en: "Langkawi",
    zh: "浮罗交怡",
    state_code: "KDH",
    postcodes: ["07000", "07100"],
    lat: 6.35,
    lng: 99.8,
  },
  {
    id: "jitra",
    en: "Jitra",
    zh: "日得拉",
    state_code: "KDH",
    postcodes: ["06000", "06010"],
    lat: 6.2681,
    lng: 100.4217,
  },

  // Kelantan (KTN)
  {
    id: "kota_bharu",
    en: "Kota Bharu",
    zh: "哥打峇鲁",
    state_code: "KTN",
    postcodes: ["15000", "15050", "15100", "15150", "15200", "15300"],
    lat: 6.1254,
    lng: 102.2381,
  },
  {
    id: "pasir_mas",
    en: "Pasir Mas",
    zh: "巴西马",
    state_code: "KTN",
    postcodes: ["17000", "17010"],
    lat: 6.0493,
    lng: 102.1399,
  },
  {
    id: "tanah_merah",
    en: "Tanah Merah",
    zh: "丹那美拉",
    state_code: "KTN",
    postcodes: ["17500", "17510"],
    lat: 5.8087,
    lng: 102.1471,
  },
  {
    id: "gua_musang",
    en: "Gua Musang",
    zh: "话望生",
    state_code: "KTN",
    postcodes: ["18300"],
    lat: 4.8844,
    lng: 101.9644,
  },

  // Melaka (MLK)
  {
    id: "melaka_city",
    en: "Melaka City",
    bm: "Bandaraya Melaka",
    zh: "马六甲市",
    state_code: "MLK",
    postcodes: ["75000", "75100", "75200", "75300", "75400", "75450"],
    lat: 2.1896,
    lng: 102.2501,
  },
  {
    id: "ayer_keroh",
    en: "Ayer Keroh",
    zh: "爱极乐",
    state_code: "MLK",
    postcodes: ["75450", "75460"],
    lat: 2.2739,
    lng: 102.2886,
  },
  {
    id: "alor_gajah",
    en: "Alor Gajah",
    zh: "亚罗牙也",
    state_code: "MLK",
    postcodes: ["78000", "78100"],
    lat: 2.3804,
    lng: 102.2089,
  },
  {
    id: "jasin",
    en: "Jasin",
    zh: "野新",
    state_code: "MLK",
    postcodes: ["77000", "77200"],
    lat: 2.3097,
    lng: 102.4302,
  },

  // Negeri Sembilan (NSN)
  {
    id: "seremban",
    en: "Seremban",
    zh: "芙蓉",
    state_code: "NSN",
    postcodes: ["70000", "70100", "70200", "70300", "70400", "70450"],
    lat: 2.7297,
    lng: 101.9381,
  },
  {
    id: "nilai",
    en: "Nilai",
    zh: "汝来",
    state_code: "NSN",
    postcodes: ["71800"],
    lat: 2.8154,
    lng: 101.7972,
  },
  {
    id: "port_dickson",
    en: "Port Dickson",
    zh: "波德申",
    state_code: "NSN",
    postcodes: ["71000", "71010", "71050"],
    lat: 2.5225,
    lng: 101.7963,
  },
  {
    id: "kuala_pilah",
    en: "Kuala Pilah",
    zh: "瓜拉庇劳",
    state_code: "NSN",
    postcodes: ["72000"],
    lat: 2.7389,
    lng: 102.2487,
  },

  // Pahang (PHG)
  {
    id: "kuantan",
    en: "Kuantan",
    zh: "关丹",
    state_code: "PHG",
    postcodes: ["25000", "25050", "25100", "25200", "25300", "26060"],
    lat: 3.8077,
    lng: 103.326,
  },
  {
    id: "temerloh",
    en: "Temerloh",
    zh: "淡马鲁",
    state_code: "PHG",
    postcodes: ["28000", "28010"],
    lat: 3.4506,
    lng: 102.4176,
  },
  {
    id: "bentong",
    en: "Bentong",
    zh: "文冬",
    state_code: "PHG",
    postcodes: ["28700", "28750"],
    lat: 3.5223,
    lng: 101.9087,
  },
  {
    id: "raub",
    en: "Raub",
    zh: "劳勿",
    state_code: "PHG",
    postcodes: ["27600"],
    lat: 3.7899,
    lng: 101.857,
  },
  {
    id: "kampung_raja_phg",
    en: "Kampung Raja",
    zh: "甘榜拉惹",
    state_code: "PHG",
    postcodes: ["39010"],
    lat: 4.5635,
    lng: 101.4091,
  },

  // Perak (PRK)
  {
    id: "ipoh",
    en: "Ipoh",
    zh: "怡保",
    state_code: "PRK",
    postcodes: ["30000", "30100", "30200", "30300", "31350", "31400"],
    lat: 4.5975,
    lng: 101.0901,
  },
  {
    id: "taiping",
    en: "Taiping",
    zh: "太平",
    state_code: "PRK",
    postcodes: ["34000", "34600", "34700"],
    lat: 4.8519,
    lng: 100.7416,
  },
  {
    id: "teluk_intan",
    en: "Teluk Intan",
    zh: "安顺",
    state_code: "PRK",
    postcodes: ["36000"],
    lat: 4.0224,
    lng: 101.0213,
  },
  {
    id: "sitiawan",
    en: "Sitiawan",
    zh: "实兆远",
    state_code: "PRK",
    postcodes: ["32000", "32040"],
    lat: 4.2163,
    lng: 100.6996,
  },
  {
    id: "kampar",
    en: "Kampar",
    zh: "金宝",
    state_code: "PRK",
    postcodes: ["31900"],
    lat: 4.3085,
    lng: 101.1537,
  },

  // Perlis (PLS)
  {
    id: "kangar",
    en: "Kangar",
    zh: "加央",
    state_code: "PLS",
    postcodes: ["01000"],
    lat: 6.4414,
    lng: 100.1986,
  },
  {
    id: "arau",
    en: "Arau",
    zh: "亚娄",
    state_code: "PLS",
    postcodes: ["02600"],
    lat: 6.4297,
    lng: 100.2698,
  },
  {
    id: "padang_besar",
    en: "Padang Besar",
    zh: "巴东勿刹",
    state_code: "PLS",
    postcodes: ["02100"],
    lat: 6.664,
    lng: 100.3216,
  },

  // Pulau Pinang (PNG)
  {
    id: "george_town",
    en: "George Town",
    zh: "乔治市",
    state_code: "PNG",
    postcodes: ["10000", "10100", "10200", "10300", "10400", "10450", "10470"],
    lat: 5.4141,
    lng: 100.3288,
  },
  {
    id: "bayan_lepas",
    en: "Bayan Lepas",
    zh: "峇六拜",
    state_code: "PNG",
    postcodes: ["11900", "11950"],
    lat: 5.2946,
    lng: 100.2659,
  },
  {
    id: "butterworth",
    en: "Butterworth",
    zh: "北海",
    state_code: "PNG",
    postcodes: ["12000", "12100", "12200", "12300", "13000"],
    lat: 5.3991,
    lng: 100.3638,
  },
  {
    id: "bukit_mertajam",
    en: "Bukit Mertajam",
    zh: "大山脚",
    state_code: "PNG",
    postcodes: ["14000", "14020"],
    lat: 5.363,
    lng: 100.4667,
  },

  // Sabah (SBH)
  {
    id: "kota_kinabalu",
    en: "Kota Kinabalu",
    zh: "亚庇",
    state_code: "SBH",
    postcodes: ["88000", "88100", "88200", "88300", "88400", "88450"],
    lat: 5.9804,
    lng: 116.0735,
  },
  {
    id: "sandakan",
    en: "Sandakan",
    zh: "山打根",
    state_code: "SBH",
    postcodes: ["90000", "90700"],
    lat: 5.8402,
    lng: 118.1179,
  },
  {
    id: "tawau",
    en: "Tawau",
    zh: "斗湖",
    state_code: "SBH",
    postcodes: ["91000"],
    lat: 4.2447,
    lng: 117.8912,
  },
  {
    id: "lahad_datu",
    en: "Lahad Datu",
    zh: "拿笃",
    state_code: "SBH",
    postcodes: ["91100"],
    lat: 5.0268,
    lng: 118.327,
  },
  {
    id: "keningau",
    en: "Keningau",
    zh: "根地咬",
    state_code: "SBH",
    postcodes: ["89000"],
    lat: 5.3378,
    lng: 116.1602,
  },

  // Sarawak (SWK)
  {
    id: "kuching",
    en: "Kuching",
    zh: "古晋",
    state_code: "SWK",
    postcodes: ["93000", "93100", "93200", "93300", "93350", "93400"],
    lat: 1.5533,
    lng: 110.3592,
  },
  {
    id: "miri",
    en: "Miri",
    zh: "美里",
    state_code: "SWK",
    postcodes: ["98000", "98100"],
    lat: 4.3995,
    lng: 113.9914,
  },
  {
    id: "sibu",
    en: "Sibu",
    zh: "诗巫",
    state_code: "SWK",
    postcodes: ["96000"],
    lat: 2.2873,
    lng: 111.8305,
  },
  {
    id: "bintulu",
    en: "Bintulu",
    zh: "民都鲁",
    state_code: "SWK",
    postcodes: ["97000"],
    lat: 3.1667,
    lng: 113.0333,
  },

  // Selangor (SGR)
  {
    id: "petaling_jaya",
    en: "Petaling Jaya",
    zh: "八打灵再也",
    state_code: "SGR",
    postcodes: ["46000", "46050", "46100", "46200", "46300", "47301", "47400", "47800", "47810"],
    lat: 3.1073,
    lng: 101.6067,
  },
  {
    id: "shah_alam",
    en: "Shah Alam",
    zh: "莎阿南",
    state_code: "SGR",
    postcodes: ["40000", "40100", "40150", "40170", "40400", "40460"],
    lat: 3.0738,
    lng: 101.5183,
  },
  {
    id: "subang_jaya",
    en: "Subang Jaya",
    zh: "梳邦再也",
    state_code: "SGR",
    postcodes: ["47500", "47600", "47610", "47620", "47630"],
    lat: 3.0567,
    lng: 101.5851,
  },
  {
    id: "klang",
    en: "Klang",
    zh: "巴生",
    state_code: "SGR",
    postcodes: ["41000", "41100", "41200", "41300", "41400", "42000"],
    lat: 3.0449,
    lng: 101.4456,
  },
  {
    id: "puchong",
    en: "Puchong",
    zh: "蒲种",
    state_code: "SGR",
    postcodes: ["47100", "47120", "47160"],
    lat: 3.0327,
    lng: 101.6188,
  },
  {
    id: "kajang",
    en: "Kajang",
    zh: "加影",
    state_code: "SGR",
    postcodes: ["43000", "43200", "43300"],
    lat: 2.9935,
    lng: 101.7874,
  },
  {
    id: "ampang",
    en: "Ampang",
    zh: "安邦",
    state_code: "SGR",
    postcodes: ["68000"],
    lat: 3.1491,
    lng: 101.7618,
  },
  {
    id: "rawang",
    en: "Rawang",
    zh: "万挠",
    state_code: "SGR",
    postcodes: ["48000", "48020"],
    lat: 3.3213,
    lng: 101.5767,
  },
  {
    id: "cyberjaya",
    en: "Cyberjaya",
    zh: "赛城",
    state_code: "SGR",
    postcodes: ["63000"],
    lat: 2.9213,
    lng: 101.6559,
  },

  // Terengganu (TRG)
  {
    id: "kuala_terengganu",
    en: "Kuala Terengganu",
    zh: "瓜拉登嘉楼",
    state_code: "TRG",
    postcodes: ["20000", "20100", "20200", "20300", "20400", "21000"],
    lat: 5.3117,
    lng: 103.1324,
  },
  {
    id: "kemaman",
    en: "Kemaman",
    zh: "甘马挽",
    state_code: "TRG",
    postcodes: ["24000", "24200", "24300"],
    lat: 4.2332,
    lng: 103.4228,
  },
  {
    id: "dungun",
    en: "Dungun",
    zh: "龙运",
    state_code: "TRG",
    postcodes: ["23000", "23100"],
    lat: 4.7567,
    lng: 103.4167,
  },
  {
    id: "kampung_raja_trg",
    en: "Kampung Raja",
    zh: "甘榜拉惹",
    state_code: "TRG",
    postcodes: ["22200"],
    lat: 5.7966,
    lng: 102.5679,
  },

  // Federal Territory: Kuala Lumpur (KUL)
  {
    id: "kuala_lumpur",
    en: "Kuala Lumpur",
    zh: "吉隆坡",
    state_code: "KUL",
    postcodes: ["50000", "50050", "50100", "50200", "50450", "50470", "51200", "53000", "55100", "58000", "59100", "60000"],
    lat: 3.139,
    lng: 101.6869,
  },
  {
    id: "cheras_kl",
    en: "Cheras",
    zh: "蕉赖",
    state_code: "KUL",
    postcodes: ["56000", "56100"],
    lat: 3.0996,
    lng: 101.7377,
  },
  {
    id: "kepong",
    en: "Kepong",
    zh: "甲洞",
    state_code: "KUL",
    postcodes: ["52100", "52200"],
    lat: 3.214,
    lng: 101.6356,
  },
  {
    id: "bangsar",
    en: "Bangsar",
    zh: "孟沙",
    state_code: "KUL",
    postcodes: ["59000", "59100"],
    lat: 3.1292,
    lng: 101.6784,
  },

  // Federal Territory: Labuan (LBN)
  {
    id: "labuan",
    en: "Labuan",
    bm: "Bandar Labuan",
    zh: "纳闽",
    state_code: "LBN",
    postcodes: ["87000", "87007", "87008"],
    lat: 5.2831,
    lng: 115.2308,
  },

  // Federal Territory: Putrajaya (PJY)
  {
    id: "putrajaya",
    en: "Putrajaya",
    zh: "布城",
    state_code: "PJY",
    postcodes: ["62000", "62050", "62100", "62250", "62300", "62502"],
    lat: 2.9264,
    lng: 101.6964,
  },
];

export const BASELINE_MALAYSIA_TOWNS: Town[] = RAW_BASELINE_TOWNS.map((item, idx) =>
  makeTown(item, idx + 1)
);

export function findStateByCodeOrSlug(
  codeOrSlug?: string | null,
  states: MalaysiaState[] = MALAYSIA_STATES
): MalaysiaState | undefined {
  if (!codeOrSlug) return undefined;
  const cleaned = codeOrSlug.trim();
  const upper = cleaned.toUpperCase();
  const isoMapped = ISO_3166_2_MY_TO_STATE_CODE[upper];
  const resolvedCode = isoMapped || upper;
  const slug = cleaned.toLowerCase().replace(/^w\.p\.\s*/i, "").replace(/[\s-]+/g, "_");
  return (
    states.find(
      (s) =>
        s.code.toUpperCase() === resolvedCode ||
        s.slug.toLowerCase() === slug ||
        s.name.en.toLowerCase() === cleaned.toLowerCase() ||
        s.name.bm.toLowerCase() === cleaned.toLowerCase()
    ) ||
    STATE_BY_CODE.get(resolvedCode) ||
    STATE_BY_SLUG.get(slug)
  );
}

export function computeDuplicateTownNameSet(towns: Town[]): Set<string> {
  const counts = new Map<string, number>();
  for (const town of towns) {
    const key = town.name.en.trim().toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count > 1) dupes.add(key);
  }
  return dupes;
}

export interface TownSearchResult {
  town: Town;
  matchedBy: "postcode" | "town" | "alias" | "district" | "state";
  matchedPostcode?: string;
  matchedAlias?: string;
  isDuplicateName: boolean;
}

/**
 * Searches Malaysian towns by town name (EN/BM/ZH), state name/code, or verified 5-digit postcode.
 * Never fabricates matches for unverified postcodes.
 */
export function searchMalaysiaTowns(
  towns: Town[],
  rawQuery: string,
  locale: Locale = "en"
): TownSearchResult[] {
  const query = rawQuery.trim();
  if (!query) return [];

  const qLower = query.toLowerCase();
  const isFiveDigitPostcode = /^\d{5}$/.test(query);
  const isNumericPrefix = /^\d{3,5}$/.test(query);
  const duplicateNames = computeDuplicateTownNameSet(towns);

  const results: Array<TownSearchResult & { score: number }> = [];

  for (const town of towns) {
    const isDuplicateName = duplicateNames.has(town.name.en.trim().toLowerCase());
    const postcodes = town.postcodes || [];

    if (isFiveDigitPostcode) {
      if (postcodes.includes(query)) {
        results.push({
          town,
          matchedBy: "postcode",
          matchedPostcode: query,
          isDuplicateName,
          score: 100,
        });
      }
      continue;
    }

    if (isNumericPrefix) {
      const matchedPostcode = postcodes.find((pc) => pc.startsWith(query));
      if (matchedPostcode) {
        results.push({
          town,
          matchedBy: "postcode",
          matchedPostcode,
          isDuplicateName,
          score: 85,
        });
      }
      continue;
    }

    const localizedName = (town.name[locale] || town.name.en).toLowerCase();
    const enName = town.name.en.toLowerCase();
    const bmName = town.name.bm.toLowerCase();
    const zhName = town.name.zh.toLowerCase();
    const slugName = town.id.replace(/_/g, " ").toLowerCase();

    const exactTown =
      localizedName === qLower || enName === qLower || bmName === qLower || zhName === qLower;
    const prefixTown =
      localizedName.startsWith(qLower) ||
      enName.startsWith(qLower) ||
      bmName.startsWith(qLower) ||
      zhName.startsWith(qLower) ||
      slugName.startsWith(qLower);
    const includesTown =
      localizedName.includes(qLower) ||
      enName.includes(qLower) ||
      bmName.includes(qLower) ||
      zhName.includes(qLower) ||
      slugName.includes(qLower);

    if (exactTown || prefixTown || includesTown) {
      const activeBoost = town.status === "active" ? 5 : 0;
      results.push({
        town,
        matchedBy: "town",
        isDuplicateName,
        score: (exactTown ? 90 : prefixTown ? 75 : 55) + activeBoost,
      });
      continue;
    }

    const aliases = town.aliases || [];
    const exactAlias = aliases.find((a) => a.toLowerCase() === qLower);
    const prefixAlias = !exactAlias ? aliases.find((a) => a.toLowerCase().startsWith(qLower)) : undefined;
    const includesAlias =
      !exactAlias && !prefixAlias ? aliases.find((a) => a.toLowerCase().includes(qLower)) : undefined;
    const matchedAlias = exactAlias || prefixAlias || includesAlias;
    if (matchedAlias) {
      const activeBoost = town.status === "active" ? 5 : 0;
      results.push({
        town,
        matchedBy: "alias",
        matchedAlias,
        isDuplicateName,
        score: (exactAlias ? 84 : prefixAlias ? 68 : 50) + activeBoost,
      });
      continue;
    }

    const districtLower = (town.district || "").toLowerCase();
    if (districtLower && districtLower.includes(qLower)) {
      const activeBoost = town.status === "active" ? 5 : 0;
      results.push({
        town,
        matchedBy: "district",
        isDuplicateName,
        score: (districtLower === qLower ? 62 : districtLower.startsWith(qLower) ? 52 : 42) + activeBoost,
      });
      continue;
    }

    const stateLower = town.state.toLowerCase();
    const stateCodeLower = town.state_code.toLowerCase();
    if (stateLower.includes(qLower) || stateCodeLower === qLower) {
      const activeBoost = town.status === "active" ? 5 : 0;
      results.push({
        town,
        matchedBy: "state",
        isDuplicateName,
        score: 35 + activeBoost,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.town.sort_order !== b.town.sort_order) return a.town.sort_order - b.town.sort_order;
    return a.town.name.en.localeCompare(b.town.name.en);
  });

  return results.map(({ town, matchedBy, matchedPostcode, matchedAlias, isDuplicateName }) => ({
    town,
    matchedBy,
    matchedPostcode,
    matchedAlias,
    isDuplicateName,
  }));
}

export interface StateTownGroup {
  state: MalaysiaState;
  towns: Town[];
  activeCount: number;
}

export function groupTownsByState(
  states: MalaysiaState[],
  towns: Town[]
): StateTownGroup[] {
  const byStateCode = new Map<string, Town[]>();
  for (const town of towns) {
    const code = town.state_code.toUpperCase();
    const list = byStateCode.get(code) || [];
    list.push(town);
    byStateCode.set(code, list);
  }

  return [...states]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((state) => {
      const stateTowns = [...(byStateCode.get(state.code.toUpperCase()) || [])].sort((a, b) => {
        if (a.status === "active" && b.status !== "active") return -1;
        if (b.status === "active" && a.status !== "active") return 1;
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return a.name.en.localeCompare(b.name.en);
      });
      return {
        state,
        towns: stateTowns,
        activeCount: stateTowns.filter((t) => t.status === "active").length,
      };
    });
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Finds the nearest Malaysian town within `maxDistanceKm` (default 150 km) from coordinates.
 * Used ONLY when the user explicitly taps "Use my location".
 */
export function findNearestMalaysiaTown(
  towns: Town[],
  lat: number,
  lng: number,
  maxDistanceKm = 150
): { town: Town; distanceKm: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best: { town: Town; distanceKm: number } | null = null;

  for (const town of towns) {
    if (typeof town.center_lat !== "number" || typeof town.center_lng !== "number") {
      continue;
    }
    const distanceKm = haversineDistanceKm(lat, lng, town.center_lat, town.center_lng);
    if (distanceKm <= maxDistanceKm && (!best || distanceKm < best.distanceKm)) {
      best = { town, distanceKm };
    }
  }

  return best;
}
