import "package:flutter/material.dart";

import "core/health_api.dart";
import "features/home/home_screen.dart";
import "theme/tokens.dart";

class VelnoxApp extends StatelessWidget {
  const VelnoxApp({super.key, required this.healthApi});

  final HealthApi healthApi;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: "Velnox",
      debugShowCheckedModeBanner: false,
      theme: buildVelnoxTheme(),
      home: HomeScreen(healthApi: healthApi),
    );
  }
}
