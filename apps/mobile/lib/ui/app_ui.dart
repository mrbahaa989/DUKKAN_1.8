import 'package:flutter/material.dart';

class DukkanUi {
  static const brand = Color(0xff176b55);
  static const spacing4 = 4.0;
  static const spacing8 = 8.0;
  static const spacing12 = 12.0;
  static const spacing16 = 16.0;
  static const radius = 16.0;

  static ThemeData theme() {
    final scheme = ColorScheme.fromSeed(seedColor: brand, brightness: Brightness.light);
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      fontFamily: 'Arial',
      scaffoldBackgroundColor: const Color(0xfff4f7f6),
      cardTheme: const CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          side: BorderSide(color: Color(0xffdde7e4)),
          borderRadius: BorderRadius.all(Radius.circular(radius)),
        ),
      ),
      inputDecorationTheme: const InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(12)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(12)),
          borderSide: BorderSide(color: Color(0xffcbd9d5)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(12)),
          borderSide: BorderSide(color: brand, width: 1.5),
        ),
        contentPadding: EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      ),
      navigationBarTheme: const NavigationBarThemeData(
        height: 70,
        elevation: 2,
        indicatorShape: RoundedRectangleBorder(
          borderRadius: BorderRadius.all(Radius.circular(12)),
        ),
      ),
      snackBarTheme: const SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
      ),
    );
  }
}

class DukkanPageHeader extends StatelessWidget {
  const DukkanPageHeader({
    super.key,
    required this.title,
    required this.subtitle,
    this.trailing,
  });

  final String title;
  final String subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 3),
              Text(subtitle, style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: Colors.grey.shade700)),
            ],
          ),
        ),
        if (trailing != null) trailing!,
      ],
    );
  }
}

class DukkanEmptyState extends StatelessWidget {
  const DukkanEmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.action,
  });

  final IconData icon;
  final String title;
  final String message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 64,
                height: 64,
                decoration: BoxDecoration(
                  color: DukkanUi.brand.withValues(alpha: .10),
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: 34, color: DukkanUi.brand),
              ),
              const SizedBox(height: 14),
              Text(title, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text(message, textAlign: TextAlign.center, style: TextStyle(color: Colors.grey.shade700)),
              if (action != null) ...[const SizedBox(height: 16), action!],
            ],
          ),
        ),
      ),
    );
  }
}

class DukkanStatusBanner extends StatelessWidget {
  const DukkanStatusBanner({
    super.key,
    required this.message,
    required this.icon,
    this.onClose,
    this.kind = DukkanStatusKind.info,
  });

  final String message;
  final IconData icon;
  final VoidCallback? onClose;
  final DukkanStatusKind kind;

  @override
  Widget build(BuildContext context) {
    final Color background;
    final Color foreground;
    switch (kind) {
      case DukkanStatusKind.success:
        background = const Color(0xffdcfce7);
        foreground = const Color(0xff166534);
      case DukkanStatusKind.warning:
        background = const Color(0xfffef3c7);
        foreground = const Color(0xff92400e);
      case DukkanStatusKind.error:
        background = const Color(0xfffee2e2);
        foreground = const Color(0xffb91c1c);
      case DukkanStatusKind.info:
        background = const Color(0xffdff3f0);
        foreground = DukkanUi.brand;
    }
    return Material(
      color: background,
      child: ListTile(
        dense: true,
        leading: Icon(icon, color: foreground),
        title: Text(message, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: foreground)),
        trailing: onClose == null ? null : IconButton(onPressed: onClose, icon: Icon(Icons.close, color: foreground)),
      ),
    );
  }
}

enum DukkanStatusKind { info, success, warning, error }
