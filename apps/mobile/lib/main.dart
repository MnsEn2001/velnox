import "package:flutter/material.dart";
import "src/features/shop/shop.dart";

void main() => runApp(const ShopApp(
      preview: bool.fromEnvironment("VELNOX_DEMO", defaultValue: false),
      origin: String.fromEnvironment("VELNOX_API_BASE_URL"),
    ));
