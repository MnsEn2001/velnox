import "package:flutter/material.dart";
import "src/features/shop/shop.dart";

const catalogOnly = bool.fromEnvironment("VELNOX_CATALOG_ONLY");
const configuredOrigin = String.fromEnvironment("VELNOX_API_BASE_URL");
const connectedCatalogOrigin =
    "https://velnox-api.ma0979354966-js91934.workers.dev";

void main() => runApp(const ShopApp(
      preview: bool.fromEnvironment("VELNOX_DEMO", defaultValue: false),
      catalogOnly: catalogOnly,
      origin: catalogOnly && configuredOrigin == ""
          ? connectedCatalogOrigin
          : configuredOrigin,
    ));
