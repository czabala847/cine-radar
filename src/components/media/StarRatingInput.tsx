"use client";

import { Star, X } from "lucide-react";

interface StarRatingInputProps {
  value: number | null;
  onChange: (rating: number | null) => void;
  disabled?: boolean;
}

export function StarRatingInput({
  value,
  onChange,
  disabled = false,
}: StarRatingInputProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-0.5 rounded-xl border border-zinc-800 bg-zinc-950/90 px-2.5 py-1.5">
        {[1, 2, 3, 4, 5].map((starIndex) => {
          const halfVal = starIndex - 0.5;
          const fullVal = starIndex;
          const isFull = value !== null && value >= fullVal;
          const isHalf = value !== null && !isFull && value >= halfVal;

          return (
            <div key={starIndex} className="relative h-6 w-6">
              {/* Icono visual */}
              <Star
                className={`h-6 w-6 transition ${
                  isFull
                    ? "fill-amber-400 text-amber-400"
                    : "text-zinc-700"
                }`}
              />
              {isHalf && (
                <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                  <Star className="h-6 w-6 fill-amber-400 text-amber-400" />
                </div>
              )}

              {/* Mitad izquierda = X.5 */}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(halfVal)}
                aria-label={`${halfVal} estrellas`}
                title={`${halfVal} ★`}
                className="absolute inset-y-0 left-0 w-1/2 cursor-pointer"
              />
              {/* Mitad derecha = X.0 */}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(fullVal)}
                aria-label={`${fullVal} estrellas`}
                title={`${fullVal} ★`}
                className="absolute inset-y-0 right-0 w-1/2 cursor-pointer"
              />
            </div>
          );
        })}
      </div>

      <span className="min-w-12 text-sm font-semibold text-amber-300">
        {value !== null ? `${value.toFixed(1)} ★` : "Sin nota"}
      </span>

      {value !== null && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(null)}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
        >
          <X className="h-3 w-3" />
          Quitar
        </button>
      )}
    </div>
  );
}
