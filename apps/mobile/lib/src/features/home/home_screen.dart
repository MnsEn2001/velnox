import "package:flutter/material.dart";

import "../../core/health_api.dart";
import "../../theme/tokens.dart";

/// หน้าแรกชั่วคราว: แสดงโลโก้ Velnox จาก velnox-logo-pack
/// และตรวจสถานะการเชื่อมต่อกับ API จริงผ่าน [HealthApi]
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.healthApi});

  final HealthApi healthApi;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late Future<HealthStatus> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.healthApi.fetch();
  }

  void _retry() {
    setState(() {
      _future = widget.healthApi.fetch();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            child: Padding(
              padding: const EdgeInsets.all(VelnoxTokens.spaceLg),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // โลโก้แนวนอน colorway light จาก velnox-logo-pack (ห้ามสร้างหรือแก้ไขโลโก้เอง)
                  Image.asset(
                    VelnoxTokens.horizontalLightLogoAsset,
                    key: const Key("velnox-wordmark"),
                    height: 56,
                    fit: BoxFit.contain,
                    semanticLabel: "Velnox",
                  ),
                  const SizedBox(height: VelnoxTokens.spaceLg),
                  FutureBuilder<HealthStatus>(
                    future: _future,
                    builder: (context, snapshot) {
                      if (snapshot.connectionState != ConnectionState.done) {
                        return const _StatusCard(
                          key: Key("health-loading"),
                          icon: Icons.sync,
                          title: "กำลังตรวจสอบระบบ",
                          subtitle: "เชื่อมต่อ Velnox API",
                        );
                      }
                      if (snapshot.hasError) {
                        return Column(
                          key: const Key("health-error"),
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const _StatusCard(
                              icon: Icons.cloud_off_outlined,
                              title: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้",
                              subtitle: "ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง",
                            ),
                            const SizedBox(height: VelnoxTokens.spaceMd),
                            FilledButton(
                              key: const Key("health-retry"),
                              onPressed: _retry,
                              child: const Text("ลองใหม่"),
                            ),
                          ],
                        );
                      }
                      final health = snapshot.data!;
                      return _StatusCard(
                        key: const Key("health-ok"),
                        icon: health.isOk
                            ? Icons.check_circle_outline
                            : Icons.error_outline,
                        title:
                            health.isOk ? "ระบบทำงานปกติ" : "ระบบยังไม่พร้อม",
                        subtitle: "${health.service} • ${health.env}",
                      );
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _StatusCard extends StatelessWidget {
  const _StatusCard(
      {super.key,
      required this.icon,
      required this.title,
      required this.subtitle});

  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return Card(
      elevation: 0,
      shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(VelnoxTokens.radiusMd)),
      child: Padding(
        padding: const EdgeInsets.all(VelnoxTokens.spaceMd),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, color: Theme.of(context).colorScheme.primary),
            const SizedBox(width: VelnoxTokens.spaceMd),
            Flexible(
                child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(title, style: textTheme.titleMedium),
                const SizedBox(height: 4),
                Text(subtitle, style: textTheme.bodySmall),
              ],
            )),
          ],
        ),
      ),
    );
  }
}
