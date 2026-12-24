import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { WallpaperCandidate } from "@omp-desktop/protocol/desktop-wallpaper";
import type { WallpaperThumbnailResult } from "./wallpaper-thumbnail-queue";

export interface WallpaperGridAppearance {
  gap: number;
  nameGap: number;
  fontSize: number | string;
  fontFamily: string;
  radius: number;
  smallRadius: number;
}

interface CellProps {
  item: WallpaperCandidate;
  index: number;
  column: number;
  preview: WallpaperThumbnailResult | null | undefined;
  configured: boolean;
  applied: boolean;
  selected: boolean;
  managing: boolean;
  disabled: boolean;
  tabbable: boolean;
  buttonRef: (node: HTMLButtonElement | null) => void;
  onFocus: (id: string) => void;
  onActivate: (id: string) => void;
}

export function WallpaperCandidateCell({
  item,
  index,
  column,
  preview,
  configured,
  applied,
  selected,
  managing,
  disabled,
  tabbable,
  buttonRef,
  onFocus,
  onActivate,
}: CellProps) {
  const { t, i18n } = useTranslation();
  const handleFocus = useCallback(() => onFocus(item.candidateId), [onFocus, item.candidateId]);
  const handleActivate = useCallback(
    () => onActivate(item.candidateId),
    [onActivate, item.candidateId],
  );
  const kind = t(`settings.appearance.wallpaper.library.${item.kind}`);
  const pressed = managing ? selected : configured;
  const status = applied
    ? t("settings.appearance.wallpaper.library.applied")
    : configured
      ? t("settings.appearance.wallpaper.library.configured", {
          defaultValue: i18n?.language?.startsWith("zh") ? "已配置" : "Configured",
        })
      : "";
  const selection = managing && selected ? t("settings.appearance.wallpaper.library.selected") : "";
  const label = `${item.name}\n${item.path}\n${kind}${status ? ` · ${status}` : ""}${selection ? ` · ${selection}` : ""}`;
  return (
    <div role="gridcell" aria-colindex={column + 1} aria-selected={pressed}>
      <button
        ref={buttonRef}
        type="button"
        className="wp-candidate"
        data-configured={configured}
        data-managing={managing}
        data-applied={applied}
        data-candidate-id={item.candidateId}
        data-candidate-index={index}
        tabIndex={tabbable ? 0 : -1}
        disabled={disabled}
        aria-label={label}
        aria-pressed={pressed}
        title={label}
        onFocus={handleFocus}
        onClick={handleActivate}
      >
        <span className="wp-candidate-cover">
          {preview?.url ? (
            <img src={preview.url} alt="" draggable={false} />
          ) : (
            <span className="wp-candidate-placeholder">
              {preview?.failed
                ? t("settings.appearance.wallpaper.library.previewUnavailable")
                : t("settings.appearance.wallpaper.library.previewLoading")}
            </span>
          )}
          <span aria-hidden className="wp-candidate-kind">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
              {item.kind === "video" ? (
                <path d="M4 2.5 13 8l-9 5.5Z" fill="currentColor" />
              ) : (
                <>
                  <rect x="1.5" y="2" width="13" height="12" rx="2" />
                  <circle cx="5.5" cy="6" r="1" />
                  <path d="m2 12 3-3 2 2 3.5-4 4 4" />
                </>
              )}
            </svg>
          </span>
          {status ? <span aria-hidden className="wp-candidate-status">{applied ? "✓ " : null}{status}</span> : null}
          {managing ? (
            <span aria-hidden className="wp-candidate-check">
              {selected ? (
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3 8 3 3 7-7" />
                </svg>
              ) : null}
            </span>
          ) : null}
        </span>
        <span className="wp-candidate-name">{item.name}</span>
      </button>
    </div>
  );
}
