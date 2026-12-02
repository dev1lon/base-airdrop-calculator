"use client";

import { useEffect, useState } from "react";

type Props = {
  fdv: number;
  setFdv: (v: number) => void;
  airdropPct: number;
  setAirdropPct: (v: number) => void;
  totalSupply: number;
  setTotalSupply: (v: number) => void;
};

type Unit = "M" | "B";
const UNIT_MULT: Record<Unit, number> = { M: 1e6, B: 1e9 };

const FDV_PRESETS = [
  { label: "$5B", value: 5_000_000_000 },
  { label: "$10B", value: 10_000_000_000 },
  { label: "$20B", value: 20_000_000_000 },
] as const;

function splitAmount(n: number): { amount: string; unit: Unit } {
  if (!Number.isFinite(n) || n <= 0) return { amount: "", unit: "B" };
  if (n >= 1e9) return { amount: trim(n / 1e9), unit: "B" };
  return { amount: trim(n / 1e6), unit: "M" };
}

function trim(n: number): string {
  return n.toFixed(4).replace(/\.?0+$/, "");
}

function fmtCompact(n: number): string {
  const { amount, unit } = splitAmount(n);
  return amount ? `${amount}${unit}` : "0";
}

function UnitToggle({
  value,
  onChange,
}: {
  value: Unit;
  onChange: (u: Unit) => void;
}) {
  return (
    <div className="flex shrink-0 bg-base-panel border border-base-border rounded-lg overflow-hidden divide-x divide-base-border">
      {(["M", "B"] as Unit[]).map((u) => (
        <button
          key={u}
          type="button"
          onClick={() => onChange(u)}
          className={`px-4 py-3 font-mono text-sm font-semibold transition-colors ${value === u ? "bg-base-blue text-white" : "text-base-text hover:bg-base-panelStrong"}`}
        >
          {u}
        </button>
      ))}
    </div>
  );
}

function AmountRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const initial = splitAmount(value);
  const [amount, setAmount] = useState(initial.amount);
  const [unit, setUnit] = useState<Unit>(initial.unit);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    const num = Number(amount);
    if (amount === "" || !Number.isFinite(num) || num < 0) {
      setBad(amount.length > 0);
      return;
    }
    setBad(false);
    const next = num * UNIT_MULT[unit];
    if (next !== value) onChange(next);
  }, [amount, unit]);

  useEffect(() => {
    const current = Number(amount) * UNIT_MULT[unit];
    if (Number.isFinite(value) && Math.abs(current - value) > 1e-6) {
      const next = splitAmount(value);
      setAmount(next.amount);
      setUnit(next.unit);
    }
  }, [value]);

  return (
    <div>
      <label className="uppercase text-xs tracking-widest text-base-mute">{label}</label>
      <div className="mt-2 flex items-center gap-2">
        <div className="flex-1 min-w-0 flex items-center bg-base-bg border border-base-border rounded-lg focus-within:border-base-blue transition-colors">
          <span className="pl-4 pr-2 text-base-mute font-mono">$</span>
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="5"
            className={`flex-1 min-w-0 bg-transparent py-3 pr-4 font-mono text-lg outline-none ${bad ? "text-base-red" : "text-base-text"}`}
          />
        </div>
        <UnitToggle value={unit} onChange={setUnit} />
      </div>
    </div>
  );
}

function SupplyRow({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  const initial = splitAmount(value);
  const [amount, setAmount] = useState(initial.amount);
  const [unit, setUnit] = useState<Unit>(initial.unit);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    const num = Number(amount);
    if (amount === "" || !Number.isFinite(num) || num <= 0) {
      setBad(amount.length > 0);
      return;
    }
    setBad(false);
    const next = num * UNIT_MULT[unit];
    if (next !== value) onChange(next);
  }, [amount, unit]);

  useEffect(() => {
    const current = Number(amount) * UNIT_MULT[unit];
    if (Number.isFinite(value) && Math.abs(current - value) > 1e-6) {
      const next = splitAmount(value);
      setAmount(next.amount);
      setUnit(next.unit);
    }
  }, [value]);

  return (
    <div>
      <label className="uppercase text-xs tracking-widest text-base-mute">Total token supply</label>
      <div className="mt-2 flex items-center gap-2">
        <div className="flex-1 min-w-0 flex items-center bg-base-bg border border-base-border rounded-lg focus-within:border-base-blue transition-colors">
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="10"
            className={`flex-1 min-w-0 bg-transparent pl-4 py-3 pr-4 font-mono text-lg outline-none ${bad ? "text-base-red" : "text-base-text"}`}
          />
        </div>
        <UnitToggle value={unit} onChange={setUnit} />
      </div>
    </div>
  );
}

export function ValuationInputs({
  fdv,
  setFdv,
  airdropPct,
  setAirdropPct,
  totalSupply,
  setTotalSupply,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-base-panel/60 border border-base-border rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="uppercase text-[11px] tracking-widest text-base-mute">
            Valuation assumptions
          </p>
          <p className="mt-0.5 text-xs font-mono text-base-text">
            ${fmtCompact(fdv)} FDV · {airdropPct.toFixed(1).replace(/\.0$/, "")}% airdrop · {fmtCompact(totalSupply)} supply
          </p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-base-border bg-white hover:bg-base-panel px-3 py-1 text-xs font-medium text-base-text transition-colors"
        >
          <span>{expanded ? "Hide" : "Customize"}</span>
          <span className="text-[10px] text-base-mute" aria-hidden>
            {expanded ? "▲" : "▼"}
          </span>
        </button>
      </div>

      {/* Quick one-click FDV presets */}
      <div className="mt-3 flex items-center gap-2">
        <span className="text-[11px] uppercase tracking-wider text-base-mute mr-1">
          FDV:
        </span>
        {FDV_PRESETS.map((p) => {
          const active = Math.abs(fdv - p.value) < 1;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => setFdv(p.value)}
              className={`flex-1 sm:flex-initial rounded-full px-3.5 py-1 text-xs font-mono font-semibold border transition-colors ${
                active
                  ? "bg-base-blue text-white border-base-blue"
                  : "bg-white text-base-text border-base-border hover:bg-base-panelStrong"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {expanded && (
        <div className="mt-5 pt-5 border-t border-base-border space-y-5">
          <AmountRow label="Fully-diluted valuation" value={fdv} onChange={setFdv} />

          <SupplyRow value={totalSupply} onChange={setTotalSupply} />

          <div>
            <div className="flex items-baseline justify-between">
              <label className="uppercase text-xs tracking-widest text-base-mute">
                % of supply allocated to airdrop
              </label>
              <span className="font-mono text-lg text-base-text">{airdropPct.toFixed(2)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={0.1}
              value={Math.min(100, Math.max(0, airdropPct))}
              onChange={(e) => setAirdropPct(Number(e.target.value))}
              className="w-full mt-4"
            />
            <div className="flex justify-between text-[10px] text-base-mute/70 mt-1 font-mono">
              <span>0%</span>
              <span>100%</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
