import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

type Theme = "light" | "dark";

interface ThemeContextType {
    theme: Theme;
    toggleTheme: () => void;
    /** Use the organization's default theme, unless the person has chosen one themselves. */
    applyDefaultTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

export function useTheme() {
    const ctx = useContext(ThemeContext);
    if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
    return ctx;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [theme, setTheme] = useState<Theme>(() => {
        if (typeof window !== "undefined") {
            const saved = localStorage.getItem("stockwell-theme") as Theme | null;
            if (saved) return saved;
            return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        }
        return "light";
    });

    useEffect(() => {
        const root = document.documentElement;
        if (theme === "dark") {
            root.classList.add("dark");
        } else {
            root.classList.remove("dark");
        }
        localStorage.setItem("stockwell-theme", theme);
    }, [theme]);

    const toggleTheme = () => {
        try { localStorage.setItem("stockwell-theme-chosen", "1"); } catch { /* ignore */ }
        setTheme((prev) => (prev === "dark" ? "light" : "dark"));
    };
    const applyDefaultTheme = (next: Theme) => {
        try { if (localStorage.getItem("stockwell-theme-chosen")) return; } catch { /* ignore */ }
        setTheme(next);
    };

    return (
        <ThemeContext.Provider value={{ theme, toggleTheme, applyDefaultTheme }}>
            {children}
        </ThemeContext.Provider>
    );
}
