import React from 'react';
import { Bookmark, ExternalLink, Trash2 } from 'lucide-react';
import type { SavedDesign } from '../types/garden.ts';

interface SavedDesignsViewProps {
  designs: SavedDesign[];
  onOpenDesign: (saved: SavedDesign) => void;
  onDeleteDesign: (id: string) => void;
  onStartNew: () => void;
}

export const SavedDesignsView: React.FC<SavedDesignsViewProps> = ({
  designs,
  onOpenDesign,
  onDeleteDesign,
  onStartNew,
}) => {
  if (designs.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E1E5DD] bg-white p-10 text-center max-w-xl mx-auto">
        <Bookmark className="w-8 h-8 text-[#7A877E] mx-auto mb-3" />
        <h2 className="font-display text-2xl font-semibold text-[#141E18]">
          No saved landscape designs yet
        </h2>
        <p className="mt-2 text-sm text-[#526056] leading-relaxed">
          Analyze a space photo, review tailored local recommendations, and save your favorites to compare costs and local nurseries later.
        </p>
        <button
          type="button"
          onClick={onStartNew}
          className="mt-5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1F5E3B] text-white text-sm font-semibold hover:bg-[#184C2F] transition-colors cursor-pointer"
        >
          Go to Design Studio
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#141E18]">
            Saved Landscape Designs
          </h1>
          <p className="mt-1 text-sm text-[#526056]">
            Reopen stored concepts to adjust quantities, review shop locations, or prepare future work orders.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {designs.map((saved) => {
          const total = saved.design.items.reduce(
            (sum, i) => sum + i.quantity * i.unitPrice,
            0
          );
          const dateLabel = new Date(saved.savedAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });

          return (
            <article
              key={saved.id}
              className="rounded-2xl border border-[#E1E5DD] bg-white overflow-hidden flex flex-col"
            >
              <div className="aspect-[4/3] bg-[#F0F2EE] overflow-hidden">
                <img
                  src={saved.photoDataUrl || saved.design.conceptImageUrl}
                  alt={saved.design.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#526056]">
                    <span>{saved.regionLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{saved.dimensions.areaSqFt} sq ft</span>
                    <span aria-hidden="true">·</span>
                    <span>{dateLabel}</span>
                  </div>
                  <h3 className="mt-1.5 font-display text-lg font-semibold text-[#141E18]">
                    {saved.design.title}
                  </h3>
                  <p className="mt-1 text-xs text-[#526056] line-clamp-2">
                    {saved.userVision || saved.design.subtitle}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#ECEFE9] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#526056]">Estimated Total</p>
                    <p className="font-mono-num text-lg font-semibold text-[#1F5E3B]">
                      ${total.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onDeleteDesign(saved.id)}
                      aria-label={`Delete ${saved.design.title}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E1E5DD] text-[#526056] hover:text-rose-700 hover:border-rose-200 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDesign(saved)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1F5E3B] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#184C2F] cursor-pointer"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
