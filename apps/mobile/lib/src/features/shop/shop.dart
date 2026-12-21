import "dart:async";
import "dart:convert";
import "package:flutter/material.dart";
import "package:flutter/services.dart";
import "package:http/http.dart" as http;
import "../../theme/tokens.dart";

const _mint = Color(0xFFECFDF5);
const _categories = <String, String>{
  "": "ทั้งหมด",
  "fashion": "แฟชั่น",
  "tech": "ไอที",
  "home": "บ้านและไลฟ์สไตล์",
  "beauty": "บิวตี้"
};
String _money(int amount) =>
    "฿${(amount / 100).toStringAsFixed(amount % 100 == 0 ? 0 : 2)}";

enum _MarketSort { recommended, lowToHigh, highToLow }

enum _PriceBand { any, underTwoHundred, twoToFive, fiveToTen, overTen }

const _sortLabels = {
  _MarketSort.recommended: "แนะนำ",
  _MarketSort.lowToHigh: "ราคาต่ำไปสูง",
  _MarketSort.highToLow: "ราคาสูงไปต่ำ",
};

const _priceLabels = {
  _PriceBand.any: "ทุกช่วงราคา",
  _PriceBand.underTwoHundred: "ต่ำกว่า ฿200",
  _PriceBand.twoToFive: "฿200–499.99",
  _PriceBand.fiveToTen: "฿500–999.99",
  _PriceBand.overTen: "฿1,000 ขึ้นไป",
};

bool _matchesPrice(int amount, _PriceBand band) => switch (band) {
      _PriceBand.any => true,
      _PriceBand.underTwoHundred => amount < 20000,
      _PriceBand.twoToFive => amount >= 20000 && amount < 50000,
      _PriceBand.fiveToTen => amount >= 50000 && amount < 100000,
      _PriceBand.overTen => amount >= 100000,
    };

class Item {
  const Item(this.id, this.title, this.description, this.category, this.store,
      this.price, this.available, this.image, this.asset);
  final String id, title, description, category, store, image, asset;
  final int price;
  final bool available;
  static Item? parse(dynamic value) {
    if (value is! Map ||
        value["id"] is! String ||
        value["title"] is! String ||
        value["priceSatang"] is! int ||
        (value["priceSatang"] as int) < 0) {
      return null;
    }
    String field(String key) =>
        value[key] is String ? value[key] as String : "";
    return Item(
        field("id"),
        field("title"),
        field("description"),
        field("category"),
        field("storeName"),
        value["priceSatang"] as int,
        value["available"] == true,
        field("imageUrl"),
        field("asset"));
  }
}

class ShopApp extends StatelessWidget {
  const ShopApp({
    super.key,
    required this.preview,
    required this.origin,
    this.catalogOnly = false,
  });
  final bool preview;
  final String origin;
  final bool catalogOnly;
  @override
  Widget build(BuildContext context) => MaterialApp(
        debugShowCheckedModeBanner: false,
        title: "VelShop",
        theme: buildVelnoxTheme(),
        home: ShopHome(
            preview: preview, origin: origin, catalogOnly: catalogOnly),
      );
}

class ShopHome extends StatefulWidget {
  const ShopHome({
    super.key,
    required this.preview,
    required this.origin,
    this.catalogOnly = false,
  });
  final bool preview;
  final String origin;
  final bool catalogOnly;
  @override
  State<ShopHome> createState() => _ShopHomeState();
}

class _ShopHomeState extends State<ShopHome> {
  final _client = http.Client();
  final _search = TextEditingController();
  final _focus = FocusNode();
  final _scroll = ScrollController();
  final GlobalKey _catalog = GlobalKey();
  final Map<String, ({Item product, int count})> _cart = {};
  final Map<String, Item> _wishlist = {};
  late Future<List<Item>> _products;
  String _category = "";
  int _page = 0;
  late bool _preview;
  _MarketSort _sort = _MarketSort.recommended;
  _PriceBand _priceBand = _PriceBand.any;
  bool _inStock = false;
  int? _demoCarrier;
  bool _demoConfirmed = false;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _preview = widget.preview && !widget.catalogOnly;
    _products = _load("");
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    _focus.dispose();
    _scroll.dispose();
    _client.close();
    super.dispose();
  }

  Future<List<Item>> _load(String query) async {
    final dynamic rows;
    if (_preview) {
      rows =
          jsonDecode(await rootBundle.loadString("assets/shop/catalog.json"));
    } else {
      final origin = Uri.tryParse(widget.origin);
      if (origin == null || origin.host.isEmpty || origin.scheme != "https") {
        throw const FormatException("Missing HTTPS API");
      }
      final uri =
          origin.resolve("/v1/catalog/products").replace(queryParameters: {
        "limit": "24",
        if (widget.catalogOnly && _category.isNotEmpty) "category": _category,
        if (query.trim().isNotEmpty) "q": query.trim()
      });
      final response = await _client.get(uri, headers: {
        "Accept": "application/json"
      }).timeout(const Duration(seconds: 8));
      if (response.statusCode != 200) {
        throw const FormatException("Catalog unavailable");
      }
      final data = jsonDecode(utf8.decode(response.bodyBytes));
      if (data is! Map) throw const FormatException("Invalid catalog");
      rows = data["items"];
    }
    if (rows is! List) throw const FormatException("Invalid catalog");
    return rows.map(Item.parse).whereType<Item>().toList(growable: false);
  }

  void _switchSource() {
    _debounce?.cancel();
    setState(() {
      _preview = !_preview;
      _category = "";
      _cart.clear();
      _wishlist.clear();
      _sort = _MarketSort.recommended;
      _priceBand = _PriceBand.any;
      _inStock = false;
      _search.clear();
      _demoCarrier = null;
      _demoConfirmed = false;
      _page = 0;
      _products = _load("");
    });
  }

  void _updateSearch(String input) {
    if (_preview) {
      setState(() {});
      return;
    }
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 275), () {
      if (mounted) _refreshProducts(input);
    });
  }

  void _refreshProducts(String query) {
    final pending = _load(query);
    setState(() {
      _products = pending;
    });
  }

  void _change(Item p, int delta) => setState(() {
        final n = (_cart[p.id]?.count ?? 0) + delta;
        if (n <= 0) {
          _cart.remove(p.id);
        } else {
          _cart[p.id] = (product: p, count: n.clamp(1, 99));
        }
      });
  void _go(int page) {
    if (page == 2 && widget.catalogOnly) return;
    _focus.unfocus();
    setState(() => _page = page);
  }

  void _selectCategory(String category) {
    setState(() {
      _category = category;
      if (widget.catalogOnly) {
        _debounce?.cancel();
        _products = _load(_search.text);
      }
    });
  }

  void _resetFilters() {
    _debounce?.cancel();
    setState(() {
      _search.clear();
      _category = "";
      _sort = _MarketSort.recommended;
      _priceBand = _PriceBand.any;
      _inStock = false;
      _products = _load("");
    });
  }

  void _toggleWishlist(Item product) => setState(() {
        if (_wishlist.remove(product.id) == null) {
          _wishlist[product.id] = product;
        }
      });

  void _showFilters() {
    var draftPrice = _priceBand;
    var draftStock = _inStock;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (ctx, redraw) => SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text("ตัวกรองสินค้า",
                    style: Theme.of(ctx).textTheme.titleLarge),
                CheckboxListTile(
                  value: draftStock,
                  onChanged: (value) =>
                      redraw(() => draftStock = value ?? false),
                  title: const Text("มีสินค้าเท่านั้น"),
                  contentPadding: EdgeInsets.zero,
                ),
                const Text("ช่วงราคา"),
                for (final band in _PriceBand.values)
                  RadioListTile<_PriceBand>(
                    title: Text(_priceLabels[band]!),
                    value: band,
                    groupValue: draftPrice,
                    onChanged: (value) {
                      if (value != null) redraw(() => draftPrice = value);
                    },
                  ),
                FilledButton(
                  onPressed: () {
                    setState(() {
                      _priceBand = draftPrice;
                      _inStock = draftStock;
                    });
                    Navigator.pop(sheetContext);
                  },
                  child: const Text("แสดงผล"),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<List<({String id, String sku, int price, bool available})>>
      _loadVariants(String id) async {
    final base = Uri.parse(widget.origin);
    if (base.scheme != "https" || base.host.isEmpty) {
      throw const FormatException("Missing HTTPS API");
    }
    final response = await _client
        .get(base.resolve("/v1/catalog/products/${Uri.encodeComponent(id)}"))
        .timeout(const Duration(seconds: 8));
    if (response.statusCode != 200) {
      throw const FormatException("Product unavailable");
    }
    final data = jsonDecode(utf8.decode(response.bodyBytes));
    if (data is! Map || data["id"] != id || data["variants"] is! List) {
      throw const FormatException("Invalid product");
    }
    return <({String id, String sku, int price, bool available})>[
      for (final variant in data["variants"] as List)
        if (variant is Map &&
            variant["id"] is String &&
            variant["sku"] is String &&
            variant["priceSatang"] is int &&
            (variant["priceSatang"] as int) >= 0)
          (
            id: variant["id"] as String,
            sku: variant["sku"] as String,
            price: variant["priceSatang"] as int,
            available: variant["available"] == true
          )
    ];
  }

  void _detail(Item p) {
    var requested = _preview ? null : _loadVariants(p.id);
    String? selected;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (ctx) => StatefulBuilder(builder: (ctx, redraw) {
        Widget action(Item picked, bool enabled) => FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: VelnoxTokens.emerald,
                foregroundColor: VelnoxTokens.ink,
              ),
              onPressed: enabled
                  ? () {
                      _change(picked, 1);
                      Navigator.pop(ctx);
                      _go(2);
                    }
                  : null,
              child: Text(enabled ? "เพิ่มลงตะกร้า" : "ยังเพิ่มลงตะกร้าไม่ได้"),
            );
        return SingleChildScrollView(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: SizedBox(
                        height: 224, child: _Image(item: p, preview: _preview)),
                  ),
                  const SizedBox(height: 12),
                  Text(p.store,
                      style: const TextStyle(
                          color: VelnoxTokens.emeraldDark,
                          fontWeight: FontWeight.w700)),
                  Text(p.title, style: Theme.of(ctx).textTheme.titleLarge),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: OutlinedButton.icon(
                      onPressed: () {
                        _toggleWishlist(p);
                        redraw(() {});
                      },
                      icon: Icon(_wishlist.containsKey(p.id)
                          ? Icons.favorite
                          : Icons.favorite_border),
                      label: Text(_wishlist.containsKey(p.id)
                          ? "นำออกจากรายการโปรด"
                          : "เก็บในรายการโปรด"),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(p.description.isEmpty
                      ? "ยังไม่มีรายละเอียดสินค้า"
                      : p.description),
                  const SizedBox(height: 8),
                  if (_preview) ...[
                    Text(_money(p.price)),
                    action(p, p.available),
                  ] else
                    FutureBuilder(
                        future: requested,
                        builder: (ctx, snapshot) {
                          if (snapshot.connectionState !=
                              ConnectionState.done) {
                            return const Text("กำลังตรวจราคาและสต็อก");
                          }
                          if (snapshot.hasError) {
                            return Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text("โหลดตัวเลือกสินค้าไม่ได้"),
                                  TextButton(
                                      onPressed: () => redraw(() {
                                            requested = _loadVariants(p.id);
                                            selected = null;
                                          }),
                                      child: const Text("ลองใหม่"))
                                ]);
                          }
                          final variants = snapshot.data ?? [];
                          final choices =
                              variants.where((v) => v.available).toList();
                          final id = selected ??
                              (choices.length == 1 ? choices.first.id : null);
                          final matching = choices.where((v) => v.id == id);
                          final chosen =
                              matching.isEmpty ? null : matching.first;
                          final picked = chosen == null
                              ? p
                              : Item(
                                  chosen.id,
                                  "${p.title} · ${chosen.sku}",
                                  p.description,
                                  p.category,
                                  p.store,
                                  chosen.price,
                                  chosen.available,
                                  p.image,
                                  p.asset);
                          return Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                if (variants.isNotEmpty)
                                  const Text("ตัวเลือกสินค้า"),
                                for (final v in variants)
                                  RadioListTile<String>(
                                    title: Text(v.sku),
                                    subtitle: Text(v.available
                                        ? _money(v.price)
                                        : "สินค้าหมด"),
                                    value: v.id,
                                    groupValue: id,
                                    onChanged: v.available
                                        ? (value) =>
                                            redraw(() => selected = value)
                                        : null,
                                  ),
                                if (chosen != null)
                                  Text(_money(chosen.price),
                                      style: const TextStyle(
                                          fontSize: 21,
                                          color: VelnoxTokens.emeraldDark,
                                          fontWeight: FontWeight.w800)),
                                if (widget.catalogOnly)
                                  const Text("ยังไม่เปิดสั่งซื้อในแอป")
                                else
                                  action(picked, chosen != null),
                              ]);
                        }),
                ]),
          ),
        );
      }),
    );
  }

  @override
  Widget build(BuildContext context) {
    final qty = _cart.values.fold<int>(0, (n, x) => n + x.count);
    return Scaffold(
      appBar: AppBar(
          backgroundColor: Colors.white,
          titleSpacing: 10,
          toolbarHeight: 58,
          title: _page == 2
              ? const Text("ตะกร้า")
              : _page == 3
                  ? const Text("รายการโปรด")
                  : Row(children: [
                      Semantics(
                          label: "VelShop",
                          child: Container(
                              width: 40,
                              height: 40,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                  color: VelnoxTokens.ink,
                                  borderRadius: BorderRadius.circular(12)),
                              child: Image.asset(
                                  "assets/brand/velnox-mark-white-512.png",
                                  width: 23,
                                  height: 23,
                                  excludeFromSemantics: true))),
                      const SizedBox(width: 8),
                      Expanded(child: _toolbarSearch())
                    ]),
          actions: [
            if (!widget.catalogOnly &&
                widget.preview &&
                widget.origin.isNotEmpty)
              TextButton(
                  onPressed: _switchSource,
                  child: Text(_preview ? "ฐานทดสอบ" : "ทดลอง")),
            if (widget.catalogOnly)
              const Padding(
                padding: EdgeInsets.only(right: 12),
                child: Tooltip(
                  message: "ดูสินค้าได้ ยังไม่เปิดบัญชีและการสั่งซื้อ",
                  child: Icon(Icons.visibility_outlined),
                ),
              )
            else
              IconButton(
                  tooltip: "ตะกร้า",
                  onPressed: () => _go(2),
                  icon: Badge(
                      label: Text("$qty"),
                      isLabelVisible: qty > 0,
                      child: const Icon(Icons.shopping_bag_outlined)))
          ]),
      bottomNavigationBar: NavigationBar(
          backgroundColor: Colors.white,
          indicatorColor: _mint,
          selectedIndex: widget.catalogOnly && _page == 3 ? 2 : _page,
          onDestinationSelected: (index) =>
              _go(widget.catalogOnly && index == 2 ? 3 : index),
          destinations: [
            const NavigationDestination(
                icon: Icon(Icons.home_outlined), label: "หน้าแรก"),
            const NavigationDestination(
                icon: Icon(Icons.storefront_outlined), label: "ตลาด"),
            if (!widget.catalogOnly)
              const NavigationDestination(
                  icon: Icon(Icons.shopping_bag_outlined), label: "ตะกร้า"),
            const NavigationDestination(
                icon: Icon(Icons.favorite_border), label: "รายการโปรด"),
          ]),
      body: SafeArea(
          top: false,
          child: Center(
              child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 900),
            child: switch (_page) {
              2 => _basket(),
              3 => _savedProducts(),
              _ => _storefront(),
            },
          ))),
    );
  }

  Widget _storefront() => CustomScrollView(controller: _scroll, slivers: [
        SliverPadding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
            sliver: SliverList.list(children: [
              if (widget.catalogOnly)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 8),
                  child: Text(
                      "ดูสินค้าจากแค็ตตาล็อก · ยังไม่เปิดบัญชีและการสั่งซื้อ"),
                ),
              if (_preview)
                const Padding(
                    padding: EdgeInsets.symmetric(vertical: 8),
                    child: Text("โหมดทดลอง · ไม่มีการสั่งซื้อหรือชำระเงินจริง",
                        style: TextStyle(
                            color: VelnoxTokens.warning, fontSize: 12))),
              if (_page == 0 && _search.text.isEmpty) _hero(),
              ...[
                const Padding(
                    padding: EdgeInsets.only(top: 16, bottom: 8),
                    child: Text("หมวดสินค้า",
                        style: TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w800))),
                _quickCategories(),
              ],
              Row(key: _catalog, children: [
                Expanded(
                    child: Text(
                        _search.text.isNotEmpty ? "ผลการค้นหา" : "สินค้าแนะนำ",
                        style: const TextStyle(
                            fontSize: 21, fontWeight: FontWeight.w800))),
              ]),
              if (_page == 1 ||
                  _inStock ||
                  _priceBand != _PriceBand.any ||
                  _sort != _MarketSort.recommended)
                _marketControls(),
            ])),
        FutureBuilder<List<Item>>(
            future: _products,
            builder: (ctx, s) {
              if (s.connectionState != ConnectionState.done) {
                return const SliverToBoxAdapter(
                    child: Padding(
                        padding: EdgeInsets.all(20),
                        child: Center(child: CircularProgressIndicator())));
              }
              if (s.hasError) {
                return SliverToBoxAdapter(
                    child: Center(
                        child: Column(children: [
                  Text(widget.origin.isEmpty
                      ? "ยังไม่ได้เชื่อม API แค็ตตาล็อก"
                      : "ยังโหลดสินค้าไม่ได้"),
                  if (widget.origin.isNotEmpty)
                    TextButton(
                        onPressed: () => _refreshProducts(_search.text),
                        child: const Text("ลองใหม่")),
                ])));
              }
              final items = s.data!
                  .where((p) =>
                      (_category.isEmpty || p.category == _category) &&
                      (!_inStock || p.available) &&
                      _matchesPrice(p.price, _priceBand) &&
                      (!_preview ||
                          p.title
                              .toLowerCase()
                              .contains(_search.text.trim().toLowerCase())))
                  .toList();
              if (_sort != _MarketSort.recommended) {
                items.sort((a, b) {
                  final order = a.price.compareTo(b.price);
                  if (order == 0) return a.id.compareTo(b.id);
                  return _sort == _MarketSort.lowToHigh ? order : -order;
                });
              }
              if (items.isEmpty) {
                return SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(children: [
                      const Text("ไม่พบสินค้าในหมวดหรือคำค้นนี้"),
                      if (_category.isNotEmpty ||
                          _search.text.isNotEmpty ||
                          _inStock ||
                          _priceBand != _PriceBand.any)
                        TextButton(
                          onPressed: _resetFilters,
                          child: const Text("ล้างตัวกรองทั้งหมด"),
                        ),
                    ]),
                  ),
                );
              }
              return SliverPadding(
                  padding: const EdgeInsets.fromLTRB(14, 0, 14, 15),
                  sliver: SliverGrid.builder(
                    gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: MediaQuery.sizeOf(context).width < 400
                            ? 2
                            : MediaQuery.sizeOf(context).width < 600
                                ? 3
                                : 4,
                        crossAxisSpacing: 9,
                        mainAxisSpacing: 9,
                        childAspectRatio: .73),
                    itemCount: items.length,
                    itemBuilder: (_, i) {
                      final p = items[i];
                      return Card(
                          clipBehavior: Clip.antiAlias,
                          elevation: 0,
                          margin: EdgeInsets.zero,
                          child: InkWell(
                              onTap: () => _detail(p),
                              child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Expanded(
                                        child: SizedBox(
                                            width: double.infinity,
                                            child: _Image(
                                                item: p, preview: _preview))),
                                    Padding(
                                        padding: const EdgeInsets.fromLTRB(
                                            9, 7, 9, 9),
                                        child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                  _categories[p.category] ??
                                                      "สินค้าทั่วไป",
                                                  style: Theme.of(context)
                                                      .textTheme
                                                      .bodySmall),
                                              Text(p.title,
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: const TextStyle(
                                                      fontWeight:
                                                          FontWeight.w700)),
                                              Text(_money(p.price),
                                                  style: const TextStyle(
                                                      color: VelnoxTokens
                                                          .emeraldDark,
                                                      fontWeight:
                                                          FontWeight.w900)),
                                            ]))
                                  ])));
                    },
                  ));
            }),
      ]);
  Widget _marketControls() => Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Wrap(
          spacing: 8,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            PopupMenuButton<_MarketSort>(
              tooltip: "จัดเรียงสินค้า",
              initialValue: _sort,
              onSelected: (value) => setState(() => _sort = value),
              itemBuilder: (context) => [
                for (final mode in _MarketSort.values)
                  PopupMenuItem(value: mode, child: Text(_sortLabels[mode]!)),
              ],
              child: Chip(
                avatar: const Icon(Icons.sort, size: 18),
                label: Text(_sortLabels[_sort]!),
              ),
            ),
            OutlinedButton.icon(
              onPressed: _showFilters,
              icon: const Icon(Icons.tune, size: 18),
              label: const Text("ตัวกรอง"),
            ),
            if (_category.isNotEmpty)
              InputChip(
                label: Text(_categories[_category]!),
                onDeleted: () => _selectCategory(""),
              ),
            if (_priceBand != _PriceBand.any)
              InputChip(
                label: Text(_priceLabels[_priceBand]!),
                onDeleted: () => setState(() => _priceBand = _PriceBand.any),
              ),
            if (_inStock)
              InputChip(
                label: const Text("มีสินค้าเท่านั้น"),
                onDeleted: () => setState(() => _inStock = false),
              ),
          ],
        ),
      );

  Widget _savedProducts() => ListView(
        padding: const EdgeInsets.all(14),
        children: [
          const Text("สินค้าที่บันทึก",
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          const Text("รายการเก็บไว้ระหว่างเปิดแอป ไม่ได้ซิงก์กับบัญชี"),
          if (_wishlist.isEmpty) ...[
            const SizedBox(height: 20),
            const Text("ยังไม่มีสินค้าในรายการโปรด"),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () => _go(1),
                child: const Text("เลือกดูสินค้า"),
              ),
            ),
          ],
          for (final item in _wishlist.values.toList().reversed)
            Card(
              child: ListTile(
                leading: SizedBox(
                  width: 44,
                  height: 44,
                  child: _Image(item: item, preview: _preview),
                ),
                title: Text(item.title),
                subtitle: Text(item.store),
                onTap: () => _detail(item),
                trailing: IconButton(
                  onPressed: () => _toggleWishlist(item),
                  tooltip: "นำออกจากรายการโปรด",
                  icon: const Icon(Icons.favorite),
                ),
              ),
            ),
        ],
      );

  Widget _toolbarSearch() => SizedBox(
      height: 42,
      child: TextField(
          controller: _search,
          focusNode: _focus,
          onChanged: _updateSearch,
          maxLength: 80,
          decoration: InputDecoration(
              counterText: "",
              contentPadding: EdgeInsets.zero,
              hintText: "ค้นหาสินค้า",
              prefixIcon: const Icon(Icons.search, size: 19),
              suffixIcon: _search.text.isEmpty
                  ? null
                  : IconButton(
                      tooltip: "ล้างคำค้น",
                      onPressed: () {
                        _search.clear();
                        _updateSearch("");
                      },
                      icon: const Icon(Icons.close, size: 18)),
              filled: true,
              fillColor: const Color(0xFFF1F5F9),
              border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(13),
                  borderSide: BorderSide.none))));

  Widget _quickCategories() {
    const icons = <String, IconData>{
      "": Icons.apps_outlined,
      "fashion": Icons.checkroom_outlined,
      "tech": Icons.devices_outlined,
      "home": Icons.chair_outlined,
      "beauty": Icons.spa_outlined
    };
    return SizedBox(
        height: 62 + MediaQuery.textScalerOf(context).scale(36),
        child: ListView(scrollDirection: Axis.horizontal, children: [
          for (final c in _categories.entries)
            Padding(
                padding: const EdgeInsets.only(right: 5),
                child: Semantics(
                    selected: _category == c.key,
                    button: true,
                    child: InkWell(
                        key: ValueKey("category-${c.key}"),
                        borderRadius: BorderRadius.circular(13),
                        onTap: () => _selectCategory(c.key),
                        child: SizedBox(
                            width: 78,
                            child: Column(children: [
                              Container(
                                  width: 52,
                                  height: 52,
                                  decoration: BoxDecoration(
                                      color: _category == c.key
                                          ? _mint
                                          : const Color(0xFFF1F5F9),
                                      border: Border.all(
                                          color: _category == c.key
                                              ? const Color(0xFFA7F3D0)
                                              : const Color(0xFFE2E8F0)),
                                      borderRadius: BorderRadius.circular(14)),
                                  child: Icon(icons[c.key],
                                      color: VelnoxTokens.emeraldDark,
                                      size: 23)),
                              const SizedBox(height: 5),
                              Text(c.value,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(fontSize: 11)),
                            ]))))),
        ]));
  }

  Widget _hero() => ClipRRect(
      borderRadius: BorderRadius.circular(17),
      child: DecoratedBox(
          decoration: const BoxDecoration(
              gradient: LinearGradient(colors: [
            Color(0xFF0F172A),
            Color(0xFF064E3B),
            Color(0xFF047857)
          ])),
          child: Stack(children: [
            Positioned(
                right: -23,
                top: -27,
                child: Container(
                    width: 138,
                    height: 138,
                    decoration: const BoxDecoration(
                        shape: BoxShape.circle, color: Color(0x2D34D399)))),
            Positioned(
                bottom: -52,
                left: -16,
                child: Container(
                    width: 118,
                    height: 118,
                    decoration: const BoxDecoration(
                        shape: BoxShape.circle, color: Color(0x18FFFFFF)))),
            Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text("VELSHOP MARKETPLACE",
                          style: TextStyle(
                              color: Color(0xFFA7F3D0),
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1)),
                      const Text("ช้อปในแบบของคุณ",
                          style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                              fontSize: 26)),
                      const Text("ค้นพบของที่ใช่ จากร้านค้าที่คุณเลือก",
                          style: TextStyle(color: Color(0xFFE2F8EE))),
                      const SizedBox(height: 9),
                      FilledButton(
                          style: FilledButton.styleFrom(
                              backgroundColor: const Color(0xFFA7F3D0),
                              foregroundColor: VelnoxTokens.ink),
                          onPressed: () {
                            final ctx = _catalog.currentContext;
                            if (ctx != null) {
                              Scrollable.ensureVisible(ctx,
                                  duration: const Duration(milliseconds: 280));
                            }
                          },
                          child: const Text("เลือกดูสินค้า")),
                    ])),
          ])));
  Widget _basket() => ListView(padding: const EdgeInsets.all(14), children: [
        TextButton(
            onPressed: () => _go(0), child: const Text("‹ กลับไปซื้อสินค้า")),
        const Text("ตะกร้าของฉัน",
            style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900)),
        if (_cart.isEmpty) const Text("ยังไม่มีสินค้าในตะกร้า"),
        for (final row in _cart.values)
          Card(
              child: ListTile(
                  title: Text(row.product.title),
                  subtitle: Text(_money(row.product.price)),
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                    IconButton(
                        tooltip: "ลดจำนวน",
                        onPressed: () => _change(row.product, -1),
                        icon: const Icon(Icons.remove)),
                    Text("${row.count}"),
                    IconButton(
                        tooltip: "เพิ่มจำนวน",
                        onPressed: () => _change(row.product, 1),
                        icon: const Icon(Icons.add)),
                  ]))),
        if (_cart.isNotEmpty) ...[
          Text(
              "ยอดสินค้า ${_money(_cart.values.fold<int>(0, (n, x) => n + x.product.price * x.count))}",
              style: const TextStyle(fontWeight: FontWeight.w900)),
          if (_preview) ...[
            const SizedBox(height: 14),
            const Text("ทดลองเลือกขนส่ง",
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
            const Text("ชื่อบริการและราคาเป็นตัวอย่าง ไม่ได้ส่งคำสั่งซื้อ"),
            RadioListTile<int>(
                title: const Text("ประหยัด · 3–5 วัน · ฿29"),
                value: 29,
                groupValue: _demoCarrier,
                onChanged: (v) => setState(() {
                      _demoCarrier = v;
                      _demoConfirmed = false;
                    })),
            RadioListTile<int>(
                title: const Text("ส่งด่วน · 1–2 วัน · ฿49"),
                value: 49,
                groupValue: _demoCarrier,
                onChanged: (v) => setState(() {
                      _demoCarrier = v;
                      _demoConfirmed = false;
                    })),
            FilledButton(
                onPressed: _demoCarrier == null
                    ? null
                    : () => setState(() => _demoConfirmed = true),
                child: const Text("ยืนยันขนส่งตัวอย่าง")),
            if (_demoConfirmed)
              const Text("บันทึกตัวเลือกในหน้านี้แล้ว · ไม่ได้สั่งซื้อ"),
          ] else
            const Text(
                "ยังไม่เปิดสั่งซื้อ ระบบจริงจะให้คุณเลือกขนส่งก่อนชำระเงิน"),
        ]
      ]);
}

class _Image extends StatelessWidget {
  const _Image({required this.item, required this.preview});
  final Item item;
  final bool preview;
  @override
  Widget build(BuildContext context) {
    const placeholder = ColoredBox(
        color: Color(0xFFEFF3F3),
        child: Center(
            child: Icon(Icons.inventory_2_outlined, color: Color(0xFF64748B))));
    if (preview &&
        RegExp(r"^assets/shop/demo/[a-z]+\.png$").hasMatch(item.asset)) {
      return Image.asset(item.asset,
          fit: BoxFit.cover, errorBuilder: (_, __, ___) => placeholder);
    }
    final url = Uri.tryParse(item.image);
    if (url?.scheme == "https" && url!.host.isNotEmpty) {
      return Image.network(item.image,
          fit: BoxFit.cover, errorBuilder: (_, __, ___) => placeholder);
    }
    return placeholder;
  }
}
