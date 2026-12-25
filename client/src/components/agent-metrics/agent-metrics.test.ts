import { describe, expect, it } from "vitest";
import { formatDuration, formatTotal } from "./format";
import { checkRange, parsePeriod, toApiQuery, toRange, withPeriod } from "./period";

const parse = (query: string) => parsePeriod(new URLSearchParams(query));

describe("period", () => {
  it("falls back to 30 days for a missing or invalid period", () => {
    for (const query of ["", "period=7d", "from=2026-12-01", "from=2026-12-09&to=2026-12-01", "from=2026-02-30&to=2026-03-02", "from=2020-01-01&to=2026-01-01"])
      expect(parse(query), query).toEqual({ kind: "30d" });
    expect(parse("period=1d")).toEqual({ kind: "1d" });
  });

  it("survives a round trip through the address and keeps other parameters", () => {
    const custom = { kind: "custom", from: "2026-12-01", to: "2026-12-24" } as const;
    const params = withPeriod(new URLSearchParams("tab=stats&period=1d"), custom);
    expect(params.toString()).toBe("tab=stats&from=2026-12-01&to=2026-12-24");
    expect(parsePeriod(params)).toEqual(custom);
    expect(withPeriod(params, { kind: "30d" }).toString()).toBe("tab=stats&period=30d");
  });

  it("asks the API for both days in full, in local time", () => {
    const query = new URLSearchParams(toApiQuery({ kind: "custom", from: "2026-12-01", to: "2026-12-24" }));
    expect(new Date(query.get("from")!)).toEqual(new Date(2026, 11, 1));
    expect(new Date(query.get("to")!)).toEqual(new Date(2026, 11, 25));
  });

  it("allows one day and 366 days, not more", () => {
    expect(checkRange({ from: "2026-12-01", to: "2026-12-01" })).toBeNull();
    expect(checkRange({ from: "2024-01-01", to: "2024-12-31" })).toBeNull();
    expect(checkRange({ from: "2024-01-01", to: "2025-01-01" })).toBe("tooLong");
    expect(checkRange({ from: "", to: "2025-01-01" })).toBe("incomplete");
  });

  it("starts a custom range from the current period", () => {
    expect(toRange({ kind: "30d" }, new Date(2026, 11, 25, 9))).toEqual({ from: "2026-11-26", to: "2026-12-25" });
  });
});

describe("format", () => {
  it("shows amounts with the precision of their total, and unknown ones as a dash", () => {
    expect(formatTotal(0.0312)).toBe("$0.0312");
    expect(formatTotal(0.0312, 8.74)).toBe("$0.03");
    expect(formatTotal(0.001, 8.74)).toBe("<$0.01");
    expect(formatTotal(null)).toBe("—");
  });

  it("formats durations", () => {
    expect([formatDuration(900), formatDuration(59_990), formatDuration(83_000), formatDuration(null)]).toEqual([
      "0.9s", "1m 0s", "1m 23s", "—",
    ]);
  });
});
