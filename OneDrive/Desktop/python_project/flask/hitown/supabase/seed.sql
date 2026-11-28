-- ============================================================================
-- Hi!Town Consumer PWA — Batu Pahat, Johor Demo Seed Data
-- Run after 202611280001_initial_schema.sql and 202611280002_rls_policies.sql
-- ============================================================================

-- 1. Towns
insert into public.towns (id, name_en, name_bm, name_zh, state, is_active, is_coming_soon, center_lat, center_lng, sort_order)
values
  ('batu-pahat', 'Batu Pahat', 'Batu Pahat', '峇株巴辖', 'Johor', true, false, 1.854800, 102.932500, 1),
  ('yong-peng', 'Yong Peng', 'Yong Peng', '永平', 'Johor', true, true, 2.013600, 103.065900, 2),
  ('kluang', 'Kluang', 'Kluang', '居銮', 'Johor', true, true, 2.030100, 103.318500, 3),
  ('muar', 'Muar', 'Muar', '麻坡', 'Johor', true, true, 2.044200, 102.568900, 4)
on conflict (id) do update set
  name_en = excluded.name_en,
  name_bm = excluded.name_bm,
  name_zh = excluded.name_zh,
  is_coming_soon = excluded.is_coming_soon,
  sort_order = excluded.sort_order;

-- 2. Categories
insert into public.categories (id, name_en, name_bm, name_zh, icon_key, accent_color, sort_order)
values
  ('coffee-tea', 'Coffee & Tea', 'Kopi & Teh', '咖啡茶饮', 'coffee', '#FF6500', 1),
  ('bakery', 'Bakery', 'Bakeri', '手作烘焙', 'croissant', '#D97706', 2),
  ('local-eats', 'Local Eats', 'Makanan Lokal', '地道美食', 'utensils', '#003D2B', 3),
  ('groceries', 'Groceries', 'Barangan Segar', '生鲜杂货', 'apple', '#15803D', 4),
  ('lifestyle', 'Lifestyle', 'Gaya Hidup', '生活好物', 'sparkles', '#B45309', 5)
on conflict (id) do update set
  name_en = excluded.name_en,
  name_bm = excluded.name_bm,
  name_zh = excluded.name_zh,
  icon_key = excluded.icon_key,
  sort_order = excluded.sort_order;

-- 3. Merchants
insert into public.merchants (
  id, slug, merchant_name, tagline_en, tagline_bm, tagline_zh,
  description_en, description_bm, description_zh,
  category_id, cover_image_url, is_featured
)
values
  (
    'mrc_ah_ma_kopitiam',
    'ah-ma-kopitiam',
    'Ah Ma Kopitiam',
    'Charcoal-roasted Hainanese kopi & kaya toast since 1978',
    'Kopi Hainan panggang arang & roti bakar kaya sejak 1978',
    '1978年炭烤海南咖啡与咖椰牛油多士',
    'A beloved Jalan Rahmat morning institution brewing thick local kopi-O, silky cham, and crisp Hainanese kaya butter toast.',
    'Kopitiam pagi kesayangan di Jalan Rahmat dengan kopi-O pekat, cham lemak berkrim dan roti bakar kaya mentega rangup.',
    '坐落于拉末路的峇株巴辖老字号茶室，坚持每日现冲浓香海南咖啡与炭烤厚牛油咖椰多士。',
    'coffee-tea',
    '/images/demo/roti-bakar-shop.jpg',
    true
  ),
  (
    'mrc_bp_artisan_bakery',
    'batu-pahat-artisan-bakery',
    'Batu Pahat Artisan Bakery',
    'Small-batch sourdough, pandan buns & flaky morning bakes',
    'Roti sourdough kumpulan kecil, ban pandan & pastri segar',
    '每日限量酸种面包、斑兰卡仕达包与酥香可颂',
    'Neighborhood micro-bakery crafting slow-fermented loaves and Malaysian-inspired pastries fresh from the oven every morning.',
    'Bakeri kejiranan menghasilkan roti fermentasi perlahan dan pastri berinspirasikan tempatan panas dari ketuhar setiap pagi.',
    '社区手作烘焙坊，采用天然老面低温发酵，融合本地斑兰与黄油香气，每天新鲜出炉。',
    'bakery',
    '/images/demo/artisan-bakery.jpg',
    true
  ),
  (
    'mrc_taman_indah_fruit',
    'taman-indah-fresh-fruit',
    'Taman Indah Fresh Fruit',
    'Farm-picked Johor tropical fruits & chilled cut-fruit boxes',
    'Buah-buahan tropika segar ladang Johor & kotak buah potong sejuk',
    '柔佛果园直送鲜果与每日现切冰爽果盒',
    'Hand-selected red dragonfruit, sweet MD2 pineapple, and seasonal Johor orchard harvests packed cleanly for self-pickup or town drop-off.',
    'Buah naga merah pilihan tangan, nanas MD2 manis dan hasil kebun Johor dibungkus kemas untuk ambil sendiri atau penghantaran bandar.',
    '严选柔佛本地红肉火龙果、MD2蜜糖黄梨及当季鲜果，提供干净卫生的现切果盒与家庭果篮。',
    'groceries',
    '/images/demo/fresh-fruit.jpg',
    true
  ),
  (
    'mrc_warung_pak_ali',
    'warung-pak-ali',
    'Warung Pak Ali',
    'Batu Pahat signature Mee Rebus & banana-leaf Nasi Lemak',
    'Mee Rebus istimewa Batu Pahat & Nasi Lemak daun pisang',
    '峇株巴辖招牌马来卤面与香蕉叶椰浆饭',
    'Rich sweet-potato gravy Mee Rebus and fragrant coconut rice wrapped warm in banana leaves with slow-simmered sambal.',
    'Mee Rebus berkuah keledek pekat dan nasi lemak wangi dibungkus hangat dalam daun pisang bersama sambal tumis.',
    '浓郁番薯浓汤马来卤面配现炸酥脆虾饼，以及慢火熬制叁巴酱的香蕉叶椰浆饭。',
    'local-eats',
    '/images/demo/local-eats.jpg',
    true
  ),
  (
    'mrc_rumah_kraf_bp',
    'rumah-kraf-bp',
    'Rumah Kraf BP',
    'Handmade Johor ceramics, pandan candles & town keepsakes',
    'Seramik buatan tangan Johor, lilin pandan & cenderahati tempatan',
    '柔佛手作陶瓷杯、斑兰香薰蜡烛与小镇文创好物',
    'Thoughtful small-batch home goods crafted by Batu Pahat makers—perfect for cozy corners and meaningful neighborhood gifting.',
    'Barangan rumah buatan tangan oleh pengkarya Batu Pahat—sesuai untuk ruang rumah dan hadiah bermakna.',
    '由峇株巴辖本地手艺人打造的小众生活器物，把南马小镇的温暖气息带回家。',
    'lifestyle',
    '/images/demo/local-lifestyle.jpg',
    false
  )
on conflict (id) do update set
  merchant_name = excluded.merchant_name,
  tagline_en = excluded.tagline_en,
  tagline_bm = excluded.tagline_bm,
  tagline_zh = excluded.tagline_zh,
  cover_image_url = excluded.cover_image_url,
  is_featured = excluded.is_featured;

-- 4. Outlets
insert into public.outlets (
  id, merchant_id, town_id, outlet_name, address_line, area_label,
  is_open, accepting_inquiries, fulfillment_modes, delivery_fee_type,
  delivery_note_en, delivery_note_bm, delivery_note_zh,
  operating_hours_text, prep_time_label, contact_channels
)
values
  (
    'out_ah_ma_jalan_rahmat',
    'mrc_ah_ma_kopitiam',
    'batu-pahat',
    'Jalan Rahmat Heritage Corner',
    '42, Jalan Rahmat, 83000 Batu Pahat, Johor',
    'Jalan Rahmat · Town Center',
    true,
    true,
    array['self_pickup', 'merchant_delivery'],
    'merchant_quote',
    'Delivery around Batu Pahat town arranged by rider; merchant confirms delivery fee via WhatsApp.',
    'Penghantaran sekitar bandar Batu Pahat oleh penunggang kedai; caj disahkan peniaga melalui WhatsApp.',
    '峇株巴辖市区可安排配送，具体运费将由店家通过 WhatsApp 与您确认。',
    'Daily · 7:00 AM – 4:30 PM',
    '10–15 mins',
    '{"whatsapp_e164": "+60127112233", "phone_e164": "+6074312233", "preferred": "whatsapp"}'::jsonb
  ),
  (
    'out_bp_bakery_flora',
    'mrc_bp_artisan_bakery',
    'batu-pahat',
    'Taman Flora Utama Bakehouse',
    '18, Jalan Flora Utama 4, 83000 Batu Pahat, Johor',
    'Taman Flora Utama',
    true,
    true,
    array['self_pickup', 'merchant_delivery'],
    'merchant_quote',
    'Same-day town delivery available after 11 AM; fee quoted by bakery based on area.',
    'Penghantaran hari sama selepas 11 pagi; caj disebut harga oleh bakeri mengikut kawasan.',
    '上午11点后可安排当日市区配送，运费由烘焙坊按区域报价。',
    'Tue–Sun · 8:30 AM – 6:00 PM',
    '15–20 mins',
    '{"whatsapp_e164": "+60167223344", "phone_e164": "+6074323344", "preferred": "whatsapp"}'::jsonb
  ),
  (
    'out_taman_indah_fruit_main',
    'mrc_taman_indah_fruit',
    'batu-pahat',
    'Taman Indah Corner Stall',
    '9, Jalan Indah 2, Taman Indah, 83000 Batu Pahat, Johor',
    'Taman Indah',
    true,
    true,
    array['self_pickup', 'merchant_delivery'],
    'merchant_quote',
    'Chilled local delivery within 8 km; merchant quotes delivery fee upon confirming basket.',
    'Penghantaran sejuk tempatan dalam 8 km; peniaga akan nyatakan caj selepas pengesahan.',
    '8公里内提供保鲜配送，店家确认鲜果后将告知配送费。',
    'Daily · 9:00 AM – 8:00 PM',
    '15 mins',
    '{"whatsapp_e164": "+60197334455", "phone_e164": "+6074334455", "preferred": "whatsapp"}'::jsonb
  ),
  (
    'out_pak_ali_penggaram',
    'mrc_warung_pak_ali',
    'batu-pahat',
    'Jalan Penggaram Kitchen',
    '77, Jalan Penggaram, 83000 Batu Pahat, Johor',
    'Jalan Penggaram',
    true,
    true,
    array['self_pickup', 'merchant_delivery'],
    'merchant_quote',
    'Lunch & tea-time dispatch available nearby; delivery fee confirmed directly by Warung Pak Ali.',
    'Penghantaran makan tengah hari & minum petang tersedia; caj disahkan terus oleh Warung Pak Ali.',
    '午市与下午茶时段支持周边外送，运费由店家直接确认。',
    'Wed–Mon · 8:00 AM – 5:00 PM',
    '15–25 mins',
    '{"whatsapp_e164": "+60137445566", "phone_e164": "+6074345566", "preferred": "whatsapp"}'::jsonb
  ),
  (
    'out_rumah_kraf_rugayah',
    'mrc_rumah_kraf_bp',
    'batu-pahat',
    'Jalan Rugayah Studio',
    '12A, Jalan Rugayah, 83000 Batu Pahat, Johor',
    'Jalan Rugayah · Old Town',
    false,
    true,
    array['self_pickup'],
    'not_applicable',
    'Studio currently closed; pre-order requests accepted for next studio pickup window.',
    'Studio sedang ditutup; permintaan pra-pesanan diterima untuk waktu ambil seterusnya.',
    '工作室目前休息中，支持预留咨询，开店后即可到店自取。',
    'Thu–Sun · 11:00 AM – 6:30 PM (Pre-order open)',
    'Next open day',
    '{"whatsapp_e164": "+60177556677", "phone_e164": "+6074356677", "preferred": "whatsapp"}'::jsonb
  )
on conflict (id) do update set
  outlet_name = excluded.outlet_name,
  is_open = excluded.is_open,
  accepting_inquiries = excluded.accepting_inquiries,
  contact_channels = excluded.contact_channels;

-- 5. Products (price_sen in integer Malaysian sen)
insert into public.products (
  id, merchant_id, outlet_id, category_id, catalog_section,
  name_en, name_bm, name_zh,
  description_en, description_bm, description_zh,
  price_sen, image_url, badge_label_en, badge_label_bm, badge_label_zh,
  is_popular, is_deal, deal_highlight_en, deal_highlight_bm, deal_highlight_zh,
  is_available, sort_order
)
values
  (
    'prd_ahma_kopi_cham_peng',
    'mrc_ah_ma_kopitiam', 'out_ah_ma_jalan_rahmat', 'coffee-tea', 'Signature Kopi',
    'Hainanese Kopi Cham Peng', 'Kopi Cham Ais Hainan', '招牌海南鸳鸯冰',
    'Velvety 1978-blend charcoal kopi layered with fragrant Ceylon teh and evaporated milk over cracked ice.',
    'Campuran kopi panggang arang 1978 bersama teh Ceylon wangi dan susu cair di atas ais.',
    '1978老字号炭烧咖啡与锡兰红茶黄金比例调配，丝滑冰爽。',
    450, '/images/demo/kopi-cham.jpg', 'Town Favorite', 'Pilihan Ramai', '人气必点',
    true, false, null, null, null, true, 1
  ),
  (
    'prd_ahma_kaya_toast',
    'mrc_ah_ma_kopitiam', 'out_ah_ma_jalan_rahmat', 'coffee-tea', 'Charcoal Toasts',
    'Charcoal Kaya & Cold Butter Toast', 'Roti Bakar Kaya & Mentega Sejuk', '炭烤咖椰厚牛油多士',
    'Crispy Hainanese white bread toasted over glowing charcoal with house-cooked pandan kaya and cold butter slabs.',
    'Roti putih Hainan dibakar arang rangup bersama kaya pandan buatan sendiri dan kepingan mentega sejuk.',
    '现烤香脆海南吐司夹入自煮班兰咖椰与冰镇厚切牛油。',
    520, '/images/demo/kaya-toast.jpg', 'Freshly Grilled', 'Bakar Segar', '现点现烤',
    true, false, null, null, null, true, 2
  ),
  (
    'prd_ahma_morning_set',
    'mrc_ah_ma_kopitiam', 'out_ah_ma_jalan_rahmat', 'coffee-tea', 'Morning Sets',
    'Batu Pahat Morning Ritual Set', 'Set Pagi Batu Pahat', '峇株巴辖经典早餐套餐',
    '1 Charcoal Kaya Butter Toast + 2 Kampung Soft-Boiled Eggs + 1 Classic Kopi or Teh.',
    '1 Roti Bakar Kaya Mentega + 2 Telur Separuh Masak Kampung + 1 Kopi atau Teh Klasik.',
    '炭烤咖椰牛油多士1份 + 甘榜半生熟蛋2粒 + 经典咖啡或奶茶1杯。',
    980, '/images/demo/morning-rituals.jpg', 'Morning Pick', 'Pilihan Pagi', '早餐精选',
    true, true, 'Town Morning Bundle · Save RM1.40 vs single items', 'Kombo Pagi · Jimat RM1.40 berbanding berasingan', '晨间人气组合 · 比单点省 RM1.40',
    true, 3
  ),
  (
    'prd_bakery_pandan_bun',
    'mrc_bp_artisan_bakery', 'out_bp_bakery_flora', 'bakery', 'Morning Pastries',
    'Pandan Gula Melaka Custard Bun', 'Ban Kastard Pandan Gula Melaka', '斑兰椰糖卡仕达软包',
    'Cloud-soft brioche bun filled with freshly squeezed pandan custard and a drizzle of Melaka palm sugar.',
    'Ban brioche gebu berinti kastard pandan segar dan sirap gula Melaka.',
    '松软布里欧修面包包裹鲜榨斑兰卡仕达馅与马六甲椰糖浆。',
    680, '/images/demo/artisan-bakery.jpg', 'Baked 8 AM', 'Bakar 8 Pagi', '每日现烤',
    true, false, null, null, null, true, 1
  ),
  (
    'prd_bakery_croissant_box',
    'mrc_bp_artisan_bakery', 'out_bp_bakery_flora', 'bakery', 'Pastry Boxes',
    'Flaky Butter Croissant Box (4 pcs)', 'Kotak Croissant Mentega (4 biji)', '法式黄油可颂礼盒（4入）',
    'Four golden French-butter croissants baked crisp every morning—ideal for office tea or family brunch.',
    'Empat croissant mentega Perancis keemasan dibakar rangup setiap pagi—sesuai untuk keluarga.',
    '4颗金黄酥脆法国黄油可颂，适合下午茶分享或家庭早午餐。',
    2600, '/images/demo/artisan-bakery.jpg', 'Weekend Pick', 'Pilihan Hujung Minggu', '分享盒装',
    false, true, 'Bakehouse Box · 4 golden croissants for sharing', 'Kotak Bakeri · 4 croissant rangup untuk dikongsi', '烘焙分享盒 · 4入超值装',
    true, 2
  ),
  (
    'prd_bakery_country_sourdough',
    'mrc_bp_artisan_bakery', 'out_bp_bakery_flora', 'bakery', 'Sourdough Loaves',
    '24-Hour Country Sourdough Boule', 'Roti Sourdough Desa 24 Jam', '24小时发酵乡村酸种面包',
    'Crisp caramelized crust with an open, tangy crumb—ask for complimentary slicing in item notes.',
    'Kerak rangup keemasan dengan isi lembut—nyatakan di nota jika mahu dihiris percuma.',
    '外皮焦香酥脆、内里气孔饱满，可免费代切（请在备注说明）。',
    1850, '/images/demo/artisan-bakery.jpg', 'Small Batch', 'Kumpulan Kecil', '限量供应',
    false, false, null, null, null, true, 3
  ),
  (
    'prd_fruit_johor_cut_box',
    'mrc_taman_indah_fruit', 'out_taman_indah_fruit_main', 'groceries', 'Ready-to-Eat Boxes',
    'Johor Tropical Mixed Fruit Box', 'Kotak Buah Tropika Campur Johor', '柔佛热带鲜切果盒',
    'Chilled red dragonfruit, honey MD2 pineapple, sweet papaya, and mango—cut fresh to order.',
    'Buah naga merah, nanas MD2 madu, betik manis dan mangga—dipotong segar mengikut permintaan.',
    '红肉火龙果、MD2蜜糖黄梨、甜木瓜与香芒，下单现切保鲜。',
    1290, '/images/demo/fresh-fruit.jpg', 'Chilled & Sweet', 'Sejuk & Manis', '现切冰爽',
    true, false, null, null, null, true, 1
  ),
  (
    'prd_fruit_family_basket',
    'mrc_taman_indah_fruit', 'out_taman_indah_fruit_main', 'groceries', 'Family Packs',
    'Taman Indah Weekly Family Fruit Pack', 'Pek Buah Keluarga Mingguan', '社区家庭一周鲜果包',
    '2kg red dragonfruit, 1 whole Johor MD2 pineapple, 1 sweet papaya, and 6 seedless oranges.',
    '2kg buah naga merah, 1 biji nanas MD2 Johor, 1 betik manis dan 6 oren tanpa biji.',
    '2公斤红肉火龙果、1颗柔佛MD2黄梨、1粒甜木瓜及6粒无籽甜橙。',
    3500, '/images/demo/fresh-fruit.jpg', 'Farm Direct', 'Terus Dari Ladang', '果园直供',
    false, true, 'Neighborhood Value Pack · Hand-picked every morning', 'Pek Jimat Kejiranan · Dipilih segar setiap pagi', '家庭鲜果特选 · 每日果园直选',
    true, 2
  ),
  (
    'prd_pakali_mee_rebus',
    'mrc_warung_pak_ali', 'out_pak_ali_penggaram', 'local-eats', 'Johor Signatures',
    'Batu Pahat Signature Mee Rebus', 'Mee Rebus Istimewa Batu Pahat', '峇株巴辖招牌马来卤面',
    'Yellow noodles drenched in rich spiced sweet-potato gravy, topped with crispy prawn fritters, green chili & lime.',
    'Mee kuning berkuah keledek berempah pekat, dihidang bersama cucur udang rangup, cili hijau & limau.',
    '弹牙黄面配浓郁香料番薯浓汤、酥脆虾饼、青椒与酸柑。',
    850, '/images/demo/local-eats.jpg', 'Local Legend', 'Legenda Lokal', '本地经典',
    true, false, null, null, null, true, 1
  ),
  (
    'prd_pakali_nasi_lemak_ayam',
    'mrc_warung_pak_ali', 'out_pak_ali_penggaram', 'local-eats', 'Rice Specialties',
    'Banana-Leaf Nasi Lemak Ayam Berempah', 'Nasi Lemak Daun Pisang Ayam Berempah', '香蕉叶香料炸鸡椰浆饭',
    'Aromatic santan rice with crispy spiced fried chicken, house sambal tumis, toasted peanuts & anchovies.',
    'Nasi santan wangi bersama ayam goreng berempah rangup, sambal tumis, kacang goreng & ikan bilis.',
    '浓郁椰浆饭配现炸香料酥鸡、秘制叁巴辣酱、脆花生与江鱼仔。',
    1150, '/images/demo/local-eats.jpg', 'Lunch Favorite', 'Pilihan Tengah Hari', '午市热卖',
    true, true, 'Lunch Pick · Includes complimentary extra sambal on request', 'Pilihan Tengah Hari · Tambah sambal percuma atas permintaan', '午市人气 · 免费附赠额外叁巴酱',
    true, 2
  ),
  (
    'prd_kraf_pandan_candle',
    'mrc_rumah_kraf_bp', 'out_rumah_kraf_rugayah', 'lifestyle', 'Home Scents',
    'Pandan & Lemongrass Soy Candle', 'Lilin Soya Pandan & Serai', '斑兰香茅手作大豆蜡烛',
    'Hand-poured 180g soy wax candle in an amber glass jar—warm notes of fresh Johor pandan leaves and lemongrass.',
    'Lilin soya 180g dituang tangan dalam balang kaca ambar—aroma daun pandan Johor dan serai segar.',
    '180克纯手工灌注大豆香薰蜡烛，散发清新柔佛斑兰叶与香茅气息。',
    4800, '/images/demo/local-lifestyle.jpg', 'Pre-order Open', 'Pra-pesanan Dibuka', '开放预留',
    false, false, null, null, null, true, 1
  ),
  (
    'prd_kraf_kopi_mug',
    'mrc_rumah_kraf_bp', 'out_rumah_kraf_rugayah', 'lifestyle', 'Tableware',
    'Hand-Thrown Ceramic Kopi Mug', 'Cawan Kopi Seramik Buatan Tangan', '手作釉面陶瓷咖啡杯',
    'Speckled warm-cream stoneware mug crafted in Batu Pahat, paired with a woven rattan coaster.',
    'Cawan seramik rona krim hangat buatan Batu Pahat, disertakan alas cawan rotan anyaman.',
    '峇株巴辖手艺人拉坯烧制暖奶油色陶瓷杯，附送编织藤制杯垫。',
    5500, '/images/demo/local-lifestyle.jpg', 'Local Maker', 'Pengkarya Lokal', '本地匠作',
    false, false, null, null, null, true, 2
  )
on conflict (id) do update set
  price_sen = excluded.price_sen,
  image_url = excluded.image_url,
  is_popular = excluded.is_popular,
  is_deal = excluded.is_deal,
  is_available = excluded.is_available;

-- 6. Product Option Groups (stable Niaga AI group_id)
insert into public.product_option_groups (
  id, group_id, product_id, name_en, name_bm, name_zh,
  min_selections, max_selections, is_available, sort_order
)
values
  ('pog_cham_sweetness', 'grp_sweetness', 'prd_ahma_kopi_cham_peng', 'Sweetness Level', 'Tahap Manis', '甜度选择', 1, 1, true, 1),
  ('pog_cham_ice', 'grp_ice_level', 'prd_ahma_kopi_cham_peng', 'Ice Preference', 'Pilihan Ais', '冰块选择', 1, 1, true, 2),
  ('pog_toast_addons', 'grp_toast_addons', 'prd_ahma_kaya_toast', 'Extra Add-ons', 'Tambahan', '加料选项', 0, 2, true, 1),
  ('pog_morning_drink', 'grp_morning_drink', 'prd_ahma_morning_set', 'Choose Your Drink', 'Pilih Minuman Anda', '选择饮品', 1, 1, true, 1),
  ('pog_fruit_dip', 'grp_fruit_dip', 'prd_fruit_johor_cut_box', 'Assam Plum Powder', 'Serbuk Asam Boi', '酸梅粉选项', 0, 1, true, 1),
  ('pog_meerebus_spice', 'grp_spice_level', 'prd_pakali_mee_rebus', 'Chili & Garnish', 'Tahap Pedas & Hiasan', '辣度与配菜', 1, 1, true, 1),
  ('pog_meerebus_extra', 'grp_meerebus_extra', 'prd_pakali_mee_rebus', 'Extra Toppings', 'Tambahan Lauk', '加料选择', 0, 2, true, 2)
on conflict (id) do nothing;

-- 7. Product Options (stable Niaga AI option_id)
insert into public.product_options (
  id, option_id, option_group_id, name_en, name_bm, name_zh,
  price_delta_sen, is_available, sort_order
)
values
  -- Sweetness
  ('opt_sweet_normal', 'opt_normal', 'pog_cham_sweetness', 'Regular (Classic)', 'Biasa (Klasik)', '标准经典', 0, true, 1),
  ('opt_sweet_kurang', 'opt_kurang_manis', 'pog_cham_sweetness', 'Less Sweet (Siu Dai)', 'Kurang Manis', '少甜（少糖）', 0, true, 2),
  ('opt_sweet_kosong', 'opt_kosong', 'pog_cham_sweetness', 'No Sugar (Kosong)', 'Tanpa Gula (Kosong)', '无糖', 0, true, 3),
  -- Ice
  ('opt_ice_regular', 'opt_ice_normal', 'pog_cham_ice', 'Regular Ice', 'Ais Biasa', '正常冰', 0, true, 1),
  ('opt_ice_less', 'opt_ice_less', 'pog_cham_ice', 'Less Ice', 'Kurang Ais', '少冰', 0, true, 2),
  -- Toast add-ons
  ('opt_toast_butter', 'opt_extra_butter', 'pog_toast_addons', 'Extra Cold Butter Slab', 'Tambah Mentega Sejuk', '加厚冷牛油', 120, true, 1),
  ('opt_toast_kaya', 'opt_extra_kaya', 'pog_toast_addons', 'Extra House Pandan Kaya', 'Tambah Kaya Pandan', '加多自制班兰咖椰', 100, true, 2),
  -- Morning set drinks
  ('opt_set_kopi_hot', 'opt_kopi_hot', 'pog_morning_drink', 'Hot Kopi-C', 'Kopi-C Panas', '热咖啡稀', 0, true, 1),
  ('opt_set_cham_iced', 'opt_cham_iced', 'pog_morning_drink', 'Iced Kopi Cham (+RM1.00)', 'Kopi Cham Ais (+RM1.00)', '冰鸳鸯（+RM1.00）', 100, true, 2),
  ('opt_set_teh_hot', 'opt_teh_hot', 'pog_morning_drink', 'Hot Teh Tarik', 'Teh Tarik Panas', '热拉茶', 0, true, 3),
  -- Fruit dip
  ('opt_fruit_asam', 'opt_asam_boi', 'pog_fruit_dip', 'Include Assam Plum Powder', 'Sertakan Serbuk Asam Boi', '附送酸梅粉', 0, true, 1),
  -- Mee rebus spice
  ('opt_mr_mild', 'opt_mild', 'pog_meerebus_spice', 'Mild (No Chili)', 'Tidak Pedas', '不辣', 0, true, 1),
  ('opt_mr_normal', 'opt_medium', 'pog_meerebus_spice', 'Classic Green Chili', 'Cili Hijau Klasik', '标准微辣', 0, true, 2),
  ('opt_mr_extra', 'opt_spicy', 'pog_meerebus_spice', 'Extra Sambal Kick', 'Tambah Sambal Pedas', '加辣叁巴', 0, true, 3),
  -- Mee rebus toppings
  ('opt_mr_cucur', 'opt_extra_cucur', 'pog_meerebus_extra', 'Extra Crispy Prawn Fritters', 'Tambah Cucur Udang Rangup', '加脆虾饼', 200, true, 1),
  ('opt_mr_egg', 'opt_boiled_egg', 'pog_meerebus_extra', 'Extra Hard-Boiled Egg', 'Tambah Telur Rebus', '加白煮蛋', 150, true, 2)
on conflict (id) do nothing;

-- 8. Sync State baseline
insert into public.sync_state (sync_key, cursor, last_synced_at, last_status)
values
  ('merchants:batu-pahat', 'seed-v1.1', timezone('utc', now()), 'succeeded'),
  ('catalog:batu-pahat', 'seed-v1.1', timezone('utc', now()), 'succeeded')
on conflict (sync_key) do nothing;
