package app.privatemoney.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** Semantic colours for Premium FinTech 2.0 financial UI across Light, Dark, and OLED Midnight. */
@Immutable
class FinanceColors(
    val positive: Color,
    val negative: Color,
    val warning: Color,
    val info: Color,
    val muted: Color,
    val raised: Color,
    val hairline: Color,
    val primaryGlow: Color,
    val cardGradientStart: Color,
    val cardGradientEnd: Color,
    val accentCyan: Color,
    val accentGold: Color,
    val accentPurple: Color,
    val glassBorder: Color,
)

val LocalFinanceColors = staticCompositionLocalOf<FinanceColors> {
    error("FinanceColors not provided")
}

/** Whether financial values should be masked with dots for privacy in public. */
val LocalPrivacyMask = compositionLocalOf { false }

enum class ThemeMode { SYSTEM, LIGHT, DARK, MIDNIGHT }

private val DarkScheme = darkColorScheme(
    primary = Color(0xFF7957E8),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFF2B2058),
    onPrimaryContainer = Color(0xFFE9DDFF),
    secondary = Color(0xFFA78BFA),
    onSecondary = Color(0xFF140D2E),
    tertiary = Color(0xFFFFB86B),
    onTertiary = Color(0xFF2B1800),
    background = Color(0xFF10131D),
    onBackground = Color(0xFFF8FAFC),
    surface = Color(0xFF1E2535),
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF171C29),
    onSurfaceVariant = Color(0xFFA1AABD),
    surfaceContainerLowest = Color(0xFF10131D),
    surfaceContainerLow = Color(0xFF171C29),
    surfaceContainer = Color(0xFF1E2535),
    surfaceContainerHigh = Color(0xFF252D40),
    surfaceContainerHighest = Color(0xFF2C354B),
    outline = Color(0xFF30394C),
    outlineVariant = Color(0xFF252D40),
    error = Color(0xFFF43F5E),
    onError = Color(0xFFFFFFFF),
)

private val MidnightScheme = darkColorScheme(
    primary = Color(0xFF7957E8),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFF271C52),
    onPrimaryContainer = Color(0xFFE9DDFF),
    secondary = Color(0xFFA78BFA),
    onSecondary = Color(0xFF000000),
    tertiary = Color(0xFFFFB86B),
    onTertiary = Color(0xFF000000),
    background = Color(0xFF000000),
    onBackground = Color(0xFFF8FAFC),
    surface = Color(0xFF0F131D),
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF07090E),
    onSurfaceVariant = Color(0xFFA1AABD),
    surfaceContainerLowest = Color(0xFF000000),
    surfaceContainerLow = Color(0xFF07090E),
    surfaceContainer = Color(0xFF0F131D),
    surfaceContainerHigh = Color(0xFF171D2B),
    surfaceContainerHighest = Color(0xFF1E2538),
    outline = Color(0xFF22293A),
    outlineVariant = Color(0xFF1A202E),
    error = Color(0xFFF43F5E),
    onError = Color(0xFFFFFFFF),
)

private val LightScheme = lightColorScheme(
    primary = Color(0xFF7557E8),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFEDE8FD),
    onPrimaryContainer = Color(0xFF2F1B7A),
    secondary = Color(0xFF398CEB),
    onSecondary = Color(0xFFFFFFFF),
    tertiary = Color(0xFFF5A34A),
    onTertiary = Color(0xFFFFFFFF),
    background = Color(0xFFF6F7FC),
    onBackground = Color(0xFF20243A),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF20243A),
    surfaceVariant = Color(0xFFEEF0F8),
    onSurfaceVariant = Color(0xFF747B91),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFF6F7FC),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerHigh = Color(0xFFEEF0F8),
    surfaceContainerHighest = Color(0xFFE5E8F1),
    outline = Color(0xFFE5E8F1),
    outlineVariant = Color(0xFFE5E8F1),
    error = Color(0xFFE11D48),
    onError = Color(0xFFFFFFFF),
)

private val DarkFinance = FinanceColors(
    positive = Color(0xFF38D9A9),
    negative = Color(0xFFF43F5E),
    warning = Color(0xFFFFB86B),
    info = Color(0xFF45B7E8),
    muted = Color(0xFFA1AABD),
    raised = Color(0xFF252D40),
    hairline = Color(0xFF30394C),
    primaryGlow = Color(0x2B7957E8),
    cardGradientStart = Color(0xFF251B4D),
    cardGradientEnd = Color(0xFF171C29),
    accentCyan = Color(0xFF45B7E8),
    accentGold = Color(0xFFFFB86B),
    accentPurple = Color(0xFFA78BFA),
    glassBorder = Color(0xFF30394C),
)

private val MidnightFinance = FinanceColors(
    positive = Color(0xFF38D9A9),
    negative = Color(0xFFF43F5E),
    warning = Color(0xFFFFB86B),
    info = Color(0xFF45B7E8),
    muted = Color(0xFFA1AABD),
    raised = Color(0xFF171D2B),
    hairline = Color(0xFF22293A),
    primaryGlow = Color(0x337957E8),
    cardGradientStart = Color(0xFF1E1640),
    cardGradientEnd = Color(0xFF0A0D14),
    accentCyan = Color(0xFF45B7E8),
    accentGold = Color(0xFFFFB86B),
    accentPurple = Color(0xFFA78BFA),
    glassBorder = Color(0xFF22293A),
)

private val LightFinance = FinanceColors(
    positive = Color(0xFF16B88A),
    negative = Color(0xFFE11D48),
    warning = Color(0xFFF5A34A),
    info = Color(0xFF398CEB),
    muted = Color(0xFF747B91),
    raised = Color(0xFFFFFFFF),
    hairline = Color(0xFFE5E8F1),
    primaryGlow = Color(0x1F7557E8),
    cardGradientStart = Color(0xFF2B1F5C),
    cardGradientEnd = Color(0xFF1B2138),
    accentCyan = Color(0xFF398CEB),
    accentGold = Color(0xFFF5A34A),
    accentPurple = Color(0xFF7557E8),
    glassBorder = Color(0xFFE5E8F1),
)

/** Numeric styles use tabular figures so columns of amounts align cleanly. */
object MoneyStyles {
    val hero = TextStyle(fontSize = 36.sp, lineHeight = 42.sp, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum", letterSpacing = (-0.8).sp)
    val large = TextStyle(fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum", letterSpacing = (-0.4).sp)
    val row = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum")
    val input = TextStyle(fontSize = 44.sp, lineHeight = 52.sp, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum", letterSpacing = (-1.2).sp)
    val small = TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, fontFeatureSettings = "tnum")
}

private val BaseTypography = Typography()
private val PmosTypography = BaseTypography.copy(
    headlineLarge = BaseTypography.headlineLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.5).sp),
    headlineMedium = BaseTypography.headlineMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = (-0.4).sp),
    headlineSmall = BaseTypography.headlineSmall.copy(fontWeight = FontWeight.SemiBold),
    titleLarge = BaseTypography.titleLarge.copy(fontWeight = FontWeight.Bold),
    titleMedium = BaseTypography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
    titleSmall = BaseTypography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
    bodyLarge = BaseTypography.bodyLarge.copy(lineHeight = 24.sp),
    bodyMedium = BaseTypography.bodyMedium.copy(lineHeight = 20.sp),
    labelLarge = BaseTypography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
    labelSmall = BaseTypography.labelSmall.copy(letterSpacing = 1.1.sp, fontWeight = FontWeight.Bold),
)

@Composable
fun PmosTheme(
    mode: ThemeMode = ThemeMode.DARK,
    isMasked: Boolean = false,
    content: @Composable () -> Unit,
) {
    val isSystemDark = isSystemInDarkTheme()
    val (scheme, finance) = when (mode) {
        ThemeMode.SYSTEM -> if (isSystemDark) DarkScheme to DarkFinance else LightScheme to LightFinance
        ThemeMode.LIGHT -> LightScheme to LightFinance
        ThemeMode.DARK -> DarkScheme to DarkFinance
        ThemeMode.MIDNIGHT -> MidnightScheme to MidnightFinance
    }

    CompositionLocalProvider(
        LocalFinanceColors provides finance,
        LocalPrivacyMask provides isMasked,
    ) {
        MaterialTheme(
            colorScheme = scheme,
            typography = PmosTypography,
            content = content,
        )
    }
}
