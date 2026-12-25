package de.melody.app;

import android.os.Build;
import android.view.View;
import android.view.WindowInsets;

/** Keeps content clear of the status bar, the navigation bar, the camera hole and the keyboard. */
final class Insets {
    private Insets() {}
    @SuppressWarnings("deprecation")
    static void apply(View v, int dp) {
        int p = Math.round(dp * v.getResources().getDisplayMetrics().density);
        v.setOnApplyWindowInsetsListener((view, w) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(p + i.left, p + i.top, p + i.right, p + i.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(p + w.getSystemWindowInsetLeft(), p + w.getSystemWindowInsetTop(), p + w.getSystemWindowInsetRight(), p + w.getSystemWindowInsetBottom());
            return w.consumeSystemWindowInsets();
        });
        if (Build.VERSION.SDK_INT < 30) v.setSystemUiVisibility(v.getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
}
