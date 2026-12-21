import "package:flutter/material.dart";

/// Design tokens ของ Velnox — ใช้สีและไฟล์โลโก้จาก velnox-logo-pack ของเจ้าของเท่านั้น
/// อ้างอิง: Docs-Main/docs/VELNOX_DESIGN_THEME.md
abstract final class VelnoxTokens {
  /// Primary dark — Slate 900
  static const Color ink = Color(0xFF0F172A);

  /// Dark background — Night
  static const Color night = Color(0xFF0B1220);

  /// Brand accent — Emerald (สำหรับพื้นหลังมืด/กราฟิกขนาดใหญ่)
  static const Color emerald = Color(0xFF10B981);

  /// Emerald dark — text-safe green on light
  static const Color emeraldDark = Color(0xFF047857);

  /// พื้นหลังสว่าง คู่กับโลโก้ colorway light
  static const Color background = Color(0xFFF8FAFC);
  static const Color border = Color(0xFFE2E8F0);
  static const Color destructive = Color(0xFFDC2626);
  static const Color warning = Color(0xFFB45309);

  static const Color paper = Color(0xFFFFFFFF);

  /// โลโก้แนวนอน colorway light จาก velnox-logo-pack
  static const String horizontalLightLogoAsset =
      "assets/brand/velnox-horizontal-light-1200.png";

  static const double spaceSm = 8;
  static const double spaceMd = 16;
  static const double spaceLg = 24;
  static const double radiusMd = 12;
}

ThemeData buildVelnoxTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: VelnoxTokens.emeraldDark,
    brightness: Brightness.light,
  ).copyWith(
    primary: VelnoxTokens.ink,
    error: VelnoxTokens.destructive,
    outlineVariant: VelnoxTokens.border,
    secondary: VelnoxTokens.emerald,
    surface: VelnoxTokens.paper,
    onSurface: VelnoxTokens.ink,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: VelnoxTokens.background,
    cardTheme: const CardTheme(
        color: VelnoxTokens.paper, surfaceTintColor: VelnoxTokens.paper),
  );
}
