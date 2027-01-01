import 'package:flutter/material.dart';

enum OpenwallaThemeAccent {
  red('Red', Color(0xFFFF424B)),
  blue('Blue', Color(0xFF1683FF)),
  grey('Grey', Color(0xFF8B95A7)),
  pink('Pink', Color(0xFFEC4899)),
  yellow('Yellow', Color(0xFFEAB308)),
  orange('Orange', Color(0xFFF27C24)),
  indigo('Indigo', Color(0xFF4F46E5)),
  violet('Violet', Color(0xFF8B5CF6));

  final String label;
  final Color color;

  const OpenwallaThemeAccent(this.label, this.color);
}

class OpenwallaTheme {
  static const Color background = Color(0xFF151B29);
  static const Color surface = Color(0xFF202636);
  static const Color surfaceAlt = Color(0xFF242B3B);
  static const Color cyan = Color(0xFF18AEEA);
  static const Color orange = Color(0xFFF27C24);
  static const Color text = Color(0xFFF8FAFC);
  static const Color muted = Color(0xFF9CA4B5);
  static const Color good = Color(0xFF22C55E);
  static const Color warning = Color(0xFFF59E0B);
  static const Color bad = Color(0xFFFF4D5C);
  static const Color info = Color(0xFF2F9CFF);

  static ThemeData build(
    Brightness brightness,
    OpenwallaThemeAccent accent,
  ) {
    final isDark = brightness == Brightness.dark;
    final primaryColor = accent.color;
    final colorScheme =
        ColorScheme.fromSeed(
          seedColor: primaryColor,
          brightness: brightness,
        ).copyWith(
          primary: primaryColor,
          secondary: cyan,
          tertiary: orange,
          surface: isDark ? surface : const Color(0xFFF5F7FB),
          surfaceContainerLowest: isDark
              ? background
              : const Color(0xFFFFFFFF),
          surfaceContainerLow: isDark
              ? surface
              : const Color(0xFFFFFFFF),
          surfaceContainer: isDark ? surfaceAlt : const Color(0xFFE9EDF5),
          surfaceContainerHigh: isDark
              ? const Color(0xFF2B3345)
              : const Color(0xFFE1E6EF),
          surfaceContainerHighest: isDark
              ? const Color(0xFF344052)
              : const Color(0xFFD6DDE9),
          onSurface: isDark ? text : const Color(0xFF172033),
          onSurfaceVariant: isDark ? muted : const Color(0xFF647086),
          outlineVariant: isDark
              ? const Color(0xFF334056)
              : const Color(0xFFC8D0DD),
          error: OpenwallaThemeAccent.red.color,
        );

    return ThemeData(
      brightness: brightness,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: isDark ? background : const Color(0xFFF5F7FB),
      useMaterial3: true,
      fontFamily: 'Roboto',
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        foregroundColor: colorScheme.onSurface,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: true,
        titleTextStyle: TextStyle(
          color: colorScheme.onSurface,
          fontSize: 20,
          fontWeight: FontWeight.w800,
        ),
      ),
      cardTheme: CardThemeData(
        color: colorScheme.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: colorScheme.surface,
        elevation: 0,
        indicatorColor: Colors.transparent,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysHide,
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(
            color: selected
                ? colorScheme.primary
                : colorScheme.onSurfaceVariant,
            size: selected ? 27 : 25,
          );
        }),
      ),
      dividerTheme: DividerThemeData(
        color: colorScheme.outlineVariant.withValues(alpha: 0.45),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: colorScheme.surfaceContainerHigh,
        contentTextStyle: TextStyle(color: colorScheme.onSurface),
        behavior: SnackBarBehavior.floating,
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: colorScheme.primary,
        linearTrackColor: colorScheme.surfaceContainerHighest,
      ),
    );
  }
}
