'use client';

import {
  Bookmark,
  BookmarkCheck,
  Droplets,
  Sun,
  MapPin,
  Sprout,
} from 'lucide-react';
import {
  SurfaceCard,
  SurfaceCardBody,
  SurfaceCardFooter,
  SurfaceCardHeader,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import type { DesignPlanArtifact, PlantRecommendation } from '@/lib/types';

interface CostBreakdownTableProps {
  artifact: DesignPlanArtifact;
  isSaved?: boolean;
  onSave?: (artifact: DesignPlanArtifact) => void;
  onFindNurseries?: (city: string) => void;
}

function formatMoney(amount: number, symbol: string, currencyCode: string) {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currencyCode,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${symbol}${amount.toLocaleString()}`;
  }
}

function PlantZoneList({ plants }: { plants: PlantRecommendation[] }) {
  if (plants.length === 0) {
    return (
      <p className="text-xs text-[#6B746C] py-3">
        No plants allocated to this zone for your current constraints.
      </p>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {plants.map((plant, idx) => (
        <div
          key={`${plant.name}-${idx}`}
          className="rounded-xl border border-[#E8E3D9] bg-[#FAF8F4]/70 p-3.5 flex flex-col gap-2"
        >
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#181C18]">
                {plant.name}
              </h4>
            </div>
            <p className="text-xs italic text-[#69726A]">
              {plant.botanicalName}
            </p>
          </div>

          <p className="text-xs leading-relaxed text-[#434B44]">
            {plant.whyItFits}
          </p>

          <div className="mt-auto pt-2 border-t border-[#EAE5DC] space-y-1 text-[11px] text-[#525B53]">
            <div className="flex items-center gap-1.5">
              <Sun className="h-3 w-3 text-[#C25E3A] shrink-0" />
              <span>{plant.lightNeed}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Droplets className="h-3 w-3 text-[#2B6B52] shrink-0" />
              <span>{plant.watering}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Sprout className="h-3 w-3 text-[#1B3B2B] shrink-0" />
              <span>{plant.potSuggestion}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CostBreakdownTable({
  artifact,
  isSaved = false,
  onSave,
  onFindNurseries,
}: CostBreakdownTableProps) {
  const defaultTab =
    artifact.plants.hanging.length > 0
      ? 'hanging'
      : artifact.plants.railing.length > 0
        ? 'railing'
        : 'floor';

  return (
    <SurfaceCard className="overflow-hidden">
      <SurfaceCardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6B746C]">
            Design Plan & Localized Estimate · {artifact.city}
          </p>
          <h3 className="font-display text-xl font-medium text-[#181C18]">
            {artifact.title}
          </h3>
          {artifact.climateNote && (
            <p className="text-xs leading-relaxed text-[#525B53]">
              {artifact.climateNote}
            </p>
          )}
        </div>

        <div className="sm:text-right shrink-0">
          <p className="text-[11px] uppercase tracking-[0.1em] text-[#6B746C]">
            Estimated Total
          </p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#1B3B2B]">
            {formatMoney(
              artifact.estimatedTotal,
              artifact.currencySymbol,
              artifact.currencyCode
            )}
          </p>
          <p className="text-[11px] text-[#6B746C]">
            {artifact.lightCondition} · {artifact.currencyCode}
          </p>
        </div>
      </SurfaceCardHeader>

      <SurfaceCardBody className="space-y-6">
        {/* 1. Architectural Layout Ideas */}
        {artifact.layoutIdeas.length > 0 && (
          <section className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#4E574F]">
              Recommended Layout Strategy
            </h4>
            <ol className="space-y-2">
              {artifact.layoutIdeas.map((idea, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 text-sm leading-relaxed text-[#2A302A]"
                >
                  <span className="font-mono-tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#EFECE4] text-[11px] font-semibold text-[#1B3B2B]">
                    {idx + 1}
                  </span>
                  <span>{idea}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* 2. Categorized Plant Recommendations */}
        <section className="space-y-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#4E574F]">
            Plant Palette by Placement Zone
          </h4>
          <Tabs defaultValue={defaultTab} className="w-full">
            <TabsList className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex">
              <TabsTrigger value="hanging">
                Hanging ({artifact.plants.hanging.length})
              </TabsTrigger>
              <TabsTrigger value="railing">
                Railing ({artifact.plants.railing.length})
              </TabsTrigger>
              <TabsTrigger value="floor">
                Floor ({artifact.plants.floor.length})
              </TabsTrigger>
            </TabsList>
            <TabsContent value="hanging">
              <PlantZoneList plants={artifact.plants.hanging} />
            </TabsContent>
            <TabsContent value="railing">
              <PlantZoneList plants={artifact.plants.railing} />
            </TabsContent>
            <TabsContent value="floor">
              <PlantZoneList plants={artifact.plants.floor} />
            </TabsContent>
          </Tabs>
        </section>

        {/* 3. Localized Itemized Cost Table */}
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#4E574F]">
              Localized Cost Breakdown ({artifact.city})
            </h4>
            <span className="text-[11px] text-[#6B746C]">
              {artifact.costItems.length} line items
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#E8E3D9]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E8E3D9] bg-[#FAF8F4] text-[11px] font-semibold uppercase tracking-wider text-[#5A635B]">
                  <th className="px-3.5 py-2.5">Item</th>
                  <th className="px-3 py-2.5">Zone</th>
                  <th className="px-3 py-2.5 text-right">Qty</th>
                  <th className="px-3 py-2.5 text-right">Unit</th>
                  <th className="px-3.5 py-2.5 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4]">
                {artifact.costItems.map((row, index) => (
                  <tr key={`${row.item}-${index}`} className="bg-white">
                    <td className="px-3.5 py-2.5">
                      <p className="font-medium text-[#181C18]">{row.item}</p>
                      {row.notes && (
                        <p className="text-[11px] text-[#6F7870] mt-0.5">
                          {row.notes}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 capitalize text-[#5A635B]">
                      {row.placement}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-[#2A302A]">
                      {row.quantity}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-[#5A635B]">
                      {formatMoney(
                        row.unitPrice,
                        artifact.currencySymbol,
                        artifact.currencyCode
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-tabular font-medium text-[#181C18]">
                      {formatMoney(
                        row.totalPrice,
                        artifact.currencySymbol,
                        artifact.currencyCode
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#DCD7CC] bg-[#FAF8F4]">
                  <td
                    colSpan={4}
                    className="px-3.5 py-3 text-xs font-semibold text-[#181C18]"
                  >
                    Estimated Turnkey Total
                  </td>
                  <td className="px-3.5 py-3 text-right font-mono-tabular text-sm font-semibold text-[#1B3B2B]">
                    {formatMoney(
                      artifact.estimatedTotal,
                      artifact.currencySymbol,
                      artifact.currencyCode
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {artifact.budgetFitNote && (
            <p className="text-xs text-[#4E574F] leading-relaxed">
              {artifact.budgetFitNote}
            </p>
          )}
        </section>
      </SurfaceCardBody>

      <SurfaceCardFooter className="flex-wrap">
        <span className="text-xs text-[#5B635C]">
          Constraints: {artifact.constraintsSummary}
        </span>
        <div className="flex items-center gap-2">
          {onFindNurseries && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onFindNurseries(artifact.city)}
            >
              <MapPin className="h-3.5 w-3.5" />
              Find Nurseries in {artifact.city.split(',')[0]}
            </Button>
          )}
          {onSave && (
            <Button
              type="button"
              size="sm"
              variant={isSaved ? 'subtle' : 'primary'}
              onClick={() => onSave(artifact)}
            >
              {isSaved ? (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5" /> Saved
                </>
              ) : (
                <>
                  <Bookmark className="h-3.5 w-3.5" /> Save Design
                </>
              )}
            </Button>
          )}
        </div>
      </SurfaceCardFooter>
    </SurfaceCard>
  );
}
