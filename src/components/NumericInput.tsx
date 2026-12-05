import { useEffect, useRef, useState } from 'react';

interface NumericInputProps {
  id?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  allowEmpty?: boolean;
  fallbackValue?: number;
  placeholder?: string;
  'aria-label'?: string;
  className?: string;
}

function clampNum(val: number, min?: number, max?: number): number {
  let out = val;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

export function NumericInput({
  id,
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  allowEmpty = false,
  fallbackValue,
  placeholder,
  'aria-label': ariaLabel,
  className,
}: NumericInputProps) {
  const [draft, setDraft] = useState<string>(value === null ? '' : String(value));
  const focusedRef = useRef(false);

  // Sync external updates (presets, card switch, reset) only when the user isn't actively editing
  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value === null ? '' : String(value));
    }
  }, [value]);

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (allowEmpty) {
        setDraft('');
        if (value !== null) onChange(null);
      } else {
        const fb = clampNum(Math.round(fallbackValue ?? value ?? min), min, max);
        setDraft(String(fb));
        if (fb !== value) onChange(fb);
      }
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      const fb = value ?? (allowEmpty ? null : clampNum(Math.round(fallbackValue ?? min), min, max));
      setDraft(fb === null ? '' : String(fb));
      return;
    }

    const clamped = clampNum(Math.round(parsed), min, max);
    setDraft(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  const applyStep = (direction: 1 | -1) => {
    const trimmed = draft.trim();
    const parsed = trimmed === '' ? null : Number(trimmed);
    const base =
      parsed !== null && Number.isFinite(parsed)
        ? parsed
        : value !== null
        ? value
        : min;

    const next = clampNum(Math.round(base + direction * step), min, max);
    setDraft(String(next));
    if (next !== value) {
      onChange(next);
    }
  };

  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={draft}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        focusedRef.current = false;
        commitDraft(draft);
      }}
      onWheel={(e) => {
        // Prevent accidental scroll-wheel jumps while scrolling the page
        e.currentTarget.blur();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          applyStep(1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          applyStep(-1);
        } else if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);

        if (raw.trim() === '') {
          if (allowEmpty && value !== null) {
            onChange(null);
          }
          return;
        }

        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;

        // Only emit live while typing if within valid bounds — never jump mid-keystroke
        if (parsed < min) return;
        if (max !== undefined && parsed > max) return;

        const rounded = Math.round(parsed);
        if (rounded !== value) {
          onChange(rounded);
        }
      }}
      className={className}
    />
  );
}
