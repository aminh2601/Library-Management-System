import React, { useEffect, useRef } from "react";
import { Chart, registerables } from "chart.js";

Chart.register(...registerables);

export function ChartCanvas({ labels, data, label = "Loans" }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    const ctx = canvasRef.current;
    if (!ctx) return;
    if (chartRef.current) {
      chartRef.current.destroy();
    }

    chartRef.current = new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label,
            data,
            backgroundColor: "#FFAA33",
            borderColor: "#FFD580",
            borderWidth: 1,
            borderRadius: 6,
          },
        ],
      },
      options: {
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: "#FAF7F2" } },
        },
        scales: {
          x: {
            ticks: { color: "#B5AEA4" },
            grid: { color: "rgba(255,255,255,0.06)" },
          },
          y: {
            beginAtZero: true,
            ticks: { color: "#B5AEA4", precision: 0 },
            grid: { color: "rgba(255,255,255,0.06)" },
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
  }, [labels, data, label]);

  return (
    <div style={{ height: 280, position: "relative" }}>
      <canvas style={{ maxWidth: "100%" }} role="img" ref={canvasRef} aria-label={label} />
    </div>
  );
}
