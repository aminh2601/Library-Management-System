import React, { useEffect, useRef } from "react";
import { Chart, registerables } from "chart.js";
import { useTheme } from "../context/ThemeContext";

Chart.register(...registerables);

// Chart.js draws on a canvas, so it cannot use CSS variables directly: read them from the page.
function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const read = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    bar: read("--amber", "#FFAA33"),
    barBorder: read("--amber-soft", "#FFD580"),
    text: read("--text", "#FAF7F2"),
    ticks: read("--text-muted", "#B5AEA4"),
    grid: read("--chart-grid", "rgba(255,255,255,0.06)"),
  };
}

export function ChartCanvas({ labels, data, label = "Loans" }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const { theme } = useTheme();

  useEffect(() => {
    const ctx = canvasRef.current;
    if (!ctx) return;
    if (chartRef.current) {
      chartRef.current.destroy();
    }
    const colors = themeColors();

    chartRef.current = new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label,
            data,
            backgroundColor: colors.bar,
            borderColor: colors.barBorder,
            borderWidth: 1,
            borderRadius: 6,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: colors.text } },
        },
        scales: {
          x: {
            ticks: { color: colors.ticks },
            grid: { color: colors.grid },
          },
          y: {
            beginAtZero: true,
            ticks: { color: colors.ticks, precision: 0 },
            grid: { color: colors.grid },
          },
        },
      },
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [labels, data, label, theme]);

  return (
    <div style={{ height: 280, position: "relative" }}>
      <canvas style={{ maxWidth: "100%" }} role="img" ref={canvasRef} aria-label={label} />
    </div>
  );
}
