'use client';

import { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  Maximize2,
  PackagePlus,
  Printer,
  Send,
  Split,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  GardenerAvailabilityEntry,
  GardenerCompletionProof,
  NurseryContract,
  OwnerGardener,
  OwnerWorkOrder,
  ProcurementLineItem,
  ProcurementOrder,
  ProjectScale,
} from '@/lib/types';
import {
  formatINR,
  formatShortDate,
  NURSERY_ITEM_CATEGORIES,
  ownerApiFetch,
  scaleLabel,
  scaleRank,
} from './ownerUtils';

interface OwnerOrdersViewProps {
  workOrders: OwnerWorkOrder[];
  gardeners: OwnerGardener[];
  availability: GardenerAvailabilityEntry[];
  contracts: NurseryContract[];
  procurements: ProcurementOrder[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

interface AllocationDraft {
  nurseryContractId: string;
  isSplitFallback: boolean;
  notes: string;
  items: Array<{
    item: string;
    category: ProcurementLineItem['category'];
    quantity: string;
    unitPrice: string;
  }>;
}

export default function OwnerOrdersView({
  workOrders,
  gardeners,
  availability,
  contracts,
  procurements,
  onRefresh,
  onToast,
}: OwnerOrdersViewProps) {
  const [scaleFilter, setScaleFilter] = useState<'all' | ProjectScale>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unassigned' | 'assigned' | 'completed'>('all');

  // Assign & Call Sheet modal
  const [assignOrder, setAssignOrder] = useState<OwnerWorkOrder | null>(null);
  const [selectedGardenerId, setSelectedGardenerId] = useState('');
  const [deadlineDate, setDeadlineDate] = useState('');
  const [visitSlot, setVisitSlot] = useState('');
  const [estimatedPayout, setEstimatedPayout] = useState('1800');
  const [supervisorNotes, setSupervisorNotes] = useState('');
  const [checklistText, setChecklistText] = useState('');
  const [assignSaving, setAssignSaving] = useState(false);

  // View printable call sheet modal
  const [viewingCallSheetOrder, setViewingCallSheetOrder] = useState<OwnerWorkOrder | null>(null);

  // Split-nursery procurement modal
  const [procOrder, setProcOrder] = useState<OwnerWorkOrder | null>(null);
  const [procDeadline, setProcDeadline] = useState('');
  const [allocations, setAllocations] = useState<AllocationDraft[]>([]);
  const [procSaving, setProcSaving] = useState(false);

  // Full-size completion photo/video preview lightbox
  const [previewProof, setPreviewProof] = useState<{
    proof: GardenerCompletionProof;
    orderId: string;
    optionTitle: string;
  } | null>(null);

  const filteredOrders = useMemo(() => {
    return workOrders.filter((w) => {
      if (scaleFilter !== 'all' && w.scale !== scaleFilter) return false;
      if (statusFilter === 'unassigned' && w.assignedGardenerId) return false;
      if (statusFilter === 'assigned' && (!w.assignedGardenerId || w.status === 'Completed')) return false;
      if (statusFilter === 'completed' && w.status !== 'Completed') return false;
      return true;
    });
  }, [workOrders, scaleFilter, statusFilter]);

  function getGardenerStatusOnDate(gardenerId: string, date: string) {
    const entry = availability.find((a) => a.gardenerId === gardenerId && a.date === date);
    return entry?.status || 'available';
  }

  function openAssignModal(order: OwnerWorkOrder) {
    setAssignOrder(order);
    setDeadlineDate(order.deadlineDate);
    setVisitSlot(order.preferredSlot);
    setSupervisorNotes(order.specialNotes || '');
    setEstimatedPayout(
      order.scale === 'large' ? '3200' : order.scale === 'medium' ? '2200' : '1500'
    );
    setChecklistText(
      [
        'Confirm drainage and sunlight placement on arrival',
        'Stage all plants, pots, potting soil, compost, and fertilizers',
        'Clean installation area and capture final handover photo',
      ].join('\n')
    );

    // Pre-pick best matching gardener (active, scale sufficient, available on date)
    const suitable = gardeners.find(
      (g) =>
        g.status === 'active' &&
        scaleRank(g.maxScale) >= scaleRank(order.scale) &&
        getGardenerStatusOnDate(g.id, order.deadlineDate) === 'available'
    );
    setSelectedGardenerId(suitable?.id || order.assignedGardenerId || gardeners[0]?.id || '');
  }

  async function handleAssignSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!assignOrder || !selectedGardenerId) return;
    setAssignSaving(true);
    try {
      const checklist = checklistText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      await ownerApiFetch('/api/owner/orders/assign', {
        method: 'POST',
        body: JSON.stringify({
          orderId: assignOrder.orderId,
          gardenerId: selectedGardenerId,
          deadlineDate,
          visitSlot,
          supervisorNotes,
          checklist,
          estimatedPayout: Number(estimatedPayout) || 0,
        }),
      });
      await onRefresh();
      setAssignOrder(null);
      onToast(`Assigned ${assignOrder.orderId}, booked calendar slot, and queued Call Sheet via WhatsApp.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send call sheet.', 'error');
    } finally {
      setAssignSaving(false);
    }
  }

  function guessCategory(name: string, fallback: string): ProcurementLineItem['category'] {
    const lower = name.toLowerCase();
    if (lower.includes('grass') || lower.includes('turf')) return 'artificial_grass';
    if (lower.includes('compost')) return 'compost';
    if (lower.includes('fertilizer') || lower.includes('npk') || lower.includes('neem')) return 'fertilizers';
    if (lower.includes('soil') || fallback === 'soil_care') return 'potting_soil';
    if (lower.includes('pot') || lower.includes('planter') || fallback === 'planter') return 'pots';
    return 'plants';
  }

  function openProcurementModal(order: OwnerWorkOrder) {
    setProcOrder(order);
    setProcDeadline(order.deadlineDate);

    const primaryContract = contracts[0]?.id || '';
    const backupContract = contracts[1]?.id || contracts[0]?.id || '';

    const materialItems = order.items
      .filter((i) => i.category !== 'labor')
      .map((i) => ({
        item: i.item,
        category: guessCategory(i.item, i.category),
        quantity: String(i.quantity),
        unitPrice: String(Math.round(i.unitPrice * 0.68)),
      }));

    // Auto-check primary nursery stock to suggest split shortfall if availableQty < required
    const primaryObj = contracts.find((c) => c.id === primaryContract);
    const primaryRows: AllocationDraft['items'] = [];
    const fallbackRows: AllocationDraft['items'] = [];

    for (const row of materialItems) {
      const catMatch = primaryObj?.catalog.find(
        (c) => c.name.toLowerCase() === row.item.toLowerCase()
      );
      const needed = Number(row.quantity) || 0;
      if (catMatch && catMatch.availableQty < needed) {
        if (catMatch.availableQty > 0) {
          primaryRows.push({
            ...row,
            quantity: String(catMatch.availableQty),
            unitPrice: String(catMatch.agreedUnitPrice),
          });
        }
        const shortfall = needed - Math.max(0, catMatch.availableQty);
        fallbackRows.push({
          ...row,
          quantity: String(shortfall),
        });
      } else {
        primaryRows.push({
          ...row,
          unitPrice: catMatch ? String(catMatch.agreedUnitPrice) : row.unitPrice,
        });
      }
    }

    const initialAllocations: AllocationDraft[] = [
      {
        nurseryContractId: primaryContract,
        isSplitFallback: false,
        notes: 'Primary nursery allocation',
        items:
          primaryRows.length > 0
            ? primaryRows
            : [{ item: '', category: 'plants', quantity: '1', unitPrice: '400' }],
      },
    ];

    if (fallbackRows.length > 0 && backupContract && backupContract !== primaryContract) {
      initialAllocations.push({
        nurseryContractId: backupContract,
        isSplitFallback: true,
        notes: 'Automatic split order for stock shortfall at primary nursery',
        items: fallbackRows,
      });
    }

    setAllocations(initialAllocations);
  }

  function addSplitSupplierAllocation() {
    const unused = contracts.find(
      (c) => !allocations.some((a) => a.nurseryContractId === c.id)
    );
    setAllocations((prev) => [
      ...prev,
      {
        nurseryContractId: unused?.id || contracts[0]?.id || '',
        isSplitFallback: true,
        notes: 'Fallback order for shortfall items',
        items: [{ item: '', category: 'plants', quantity: '1', unitPrice: '450' }],
      },
    ]);
  }

  async function handleSubmitProcurement(e: React.FormEvent) {
    e.preventDefault();
    if (!procOrder) return;
    setProcSaving(true);
    try {
      await ownerApiFetch('/api/owner/procurements', {
        method: 'POST',
        body: JSON.stringify({
          workOrderId: procOrder.orderId,
          allocations: allocations.map((a) => ({
            nurseryContractId: a.nurseryContractId,
            isSplitFallback: a.isSplitFallback,
            deadlineDate: procDeadline,
            notes: a.notes,
            items: a.items
              .filter((item) => item.item.trim() && Number(item.quantity) > 0)
              .map((item) => ({
                item: item.item,
                category: item.category,
                quantity: Number(item.quantity) || 1,
                unitPrice: Number(item.unitPrice) || 0,
              })),
          })),
        }),
      });
      await onRefresh();
      setProcOrder(null);
      onToast(
        allocations.length > 1
          ? `Dispatched ${allocations.length} split nursery purchase orders via WhatsApp.`
          : 'Purchase order dispatched to nursery via WhatsApp.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send PO.', 'error');
    } finally {
      setProcSaving(false);
    }
  }

  async function handleUpdatePoStatus(poId: string, status: ProcurementOrder['status']) {
    try {
      await ownerApiFetch(`/api/owner/procurements/${poId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
      onToast(`Updated ${poId} to ${status}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update PO.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl font-medium text-[#1D241E]">
            Work Orders, Call Sheets & Procurement
          </h2>
          <p className="mt-1 text-sm text-[#5C584F]">
            Match projects by scale and availability, dispatch gardener Call Sheets, and split nursery POs when stock runs short.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scaleFilter}
            onChange={(e) => setScaleFilter(e.target.value as 'all' | ProjectScale)}
            className="rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E] outline-none focus:border-[#1B3B2B]"
          >
            <option value="all">All Scales</option>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'unassigned' | 'assigned' | 'completed')
            }
            className="rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E] outline-none focus:border-[#1B3B2B]"
          >
            <option value="all">All Statuses</option>
            <option value="unassigned">Unassigned</option>
            <option value="assigned">Assigned</option>
            <option value="completed">Completed</option>
          </select>
        </div>
      </div>

      {/* Work Orders List */}
      <div className="space-y-4">
        {filteredOrders.length === 0 ? (
          <div className="rounded-xl border border-[#E4DFD4] bg-white px-6 py-12 text-center text-sm text-[#6B6559]">
            No work orders match the selected filters.
          </div>
        ) : (
          filteredOrders.map((order) => {
            const linkedPos = procurements.filter((p) => p.workOrderId === order.orderId);
            const isCompleted = order.status === 'Completed';
            const isClosed = isCompleted || order.status === 'Cancelled';
            const proofs = Array.isArray(order.completionProofs) ? order.completionProofs : [];
            return (
              <article
                key={order.orderId}
                className="overflow-hidden rounded-xl border border-[#E4DFD4] bg-white"
              >
                <div className="flex flex-col gap-3 border-b border-[#EFECE5] bg-[#FAF8F4] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-xs font-semibold text-[#1B3B2B]">
                        {order.orderId}
                      </span>
                      <span className="rounded bg-[#EFECE5] px-2 py-0.5 text-[11px] font-medium text-[#4A463E]">
                        {scaleLabel(order.scale)} Scale
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          isCompleted
                            ? 'bg-[#EAF2EC] text-[#1B3B2B]'
                            : !order.assignedGardenerId
                              ? 'bg-[#FDF1EC] text-[#8F3E21]'
                              : 'bg-[#FDF6E7] text-[#8A5A10]'
                        }`}
                      >
                        {order.status}
                      </span>
                    </div>
                    <h3 className="mt-1 font-display text-lg font-medium text-[#1D241E]">
                      {order.optionTitle}
                    </h3>
                    <p className="text-xs text-[#5C584F]">
                      {order.customerName} (<span className="font-mono-tabular">{order.customerPhone}</span>) · {order.siteAddress}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isClosed && (
                      <button
                        type="button"
                        onClick={() => openProcurementModal(order)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1D241E] hover:bg-[#FAF8F4] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        Order Materials / Split PO
                      </button>
                    )}

                    {proofs.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewProof({
                            proof: proofs[0],
                            orderId: order.orderId,
                            optionTitle: order.optionTitle,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1B3B2B] hover:bg-[#FAF8F4] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        View Proof ({proofs.length})
                      </button>
                    )}

                    {order.callSheet && (
                      <button
                        type="button"
                        onClick={() => setViewingCallSheetOrder(order)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-white px-3 py-2 text-xs font-medium text-[#1B3B2B] hover:bg-[#FAF8F4] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ClipboardList className="h-3.5 w-3.5" />
                        View Call Sheet
                      </button>
                    )}

                    {!isClosed && (
                      <button
                        type="button"
                        onClick={() => openAssignModal(order)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 py-2 text-xs font-medium text-white hover:bg-[#244E39] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {order.assignedGardenerId ? 'Reassign & Call Sheet' : 'Assign & Send Call Sheet'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 px-5 py-4 md:grid-cols-4 text-xs">
                  <div>
                    <span className="block text-[#7A7467]">Deadline / Visit Slot</span>
                    <span className="font-mono-tabular font-medium text-[#1D241E]">
                      {formatShortDate(order.deadlineDate)} ({order.deadlineDate})
                    </span>
                    <span className="block text-[#5C584F]">{order.preferredSlot}</span>
                  </div>
                  <div>
                    <span className="block text-[#7A7467]">Assigned Gardener</span>
                    <span className="font-medium text-[#1D241E]">
                      {order.assignedGardenerName || 'Not assigned yet'}
                    </span>
                    {order.callSheet?.waMeLink && (
                      <a
                        href={order.callSheet.waMeLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 text-[#1B3B2B] hover:underline"
                      >
                        Open WhatsApp <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div>
                    <span className="block text-[#7A7467]">Order Value</span>
                    <span className="font-mono-tabular font-semibold text-[#1D241E]">
                      {formatINR(order.totalAmount, order.currencySymbol)}
                    </span>
                    <span className="block font-mono-tabular text-[#5C584F]">
                      Token {formatINR(order.tokenPaid, order.currencySymbol)} · Bal{' '}
                      {formatINR(order.balanceOnCompletion, order.currencySymbol)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#7A7467]">Materials Required</span>
                    <span className="font-mono-tabular font-medium text-[#1D241E]">
                      {order.items.filter((i) => i.category !== 'labor').length} line items
                    </span>
                    <span className="block text-[#5C584F]">
                      {linkedPos.length} nursery PO{linkedPos.length === 1 ? '' : 's'} linked
                    </span>
                  </div>
                </div>

                {/* Linked Nursery POs */}
                {linkedPos.length > 0 && (
                  <div className="border-t border-[#EFECE5] bg-[#FCFBF8] px-5 py-3">
                    <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-[#7A7467]">
                      Linked Nursery Purchase Orders
                    </div>
                    <div className="space-y-2">
                      {linkedPos.map((po) => (
                        <div
                          key={po.poId}
                          className="flex flex-col gap-2 rounded-lg border border-[#E4DFD4] bg-white px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div>
                            <span className="font-mono-tabular font-semibold text-[#1D241E]">
                              {po.poId}
                            </span>{' '}
                            {po.isSplitFallback && (
                              <span className="ml-1 rounded bg-[#FDF1EC] px-1.5 py-0.5 text-[10px] font-medium text-[#8F3E21]">
                                Split Fallback
                              </span>
                            )}
                            <span className="ml-2 font-medium text-[#4A463E]">
                              {po.nurseryName}
                            </span>
                            <span className="ml-2 text-[#7A7467]">
                              {po.items.map((i) => `${i.item} ×${i.quantity}`).join(', ')}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono-tabular font-medium text-[#1D241E]">
                              {formatINR(po.totalAmount)} ({po.discountPercent}% off)
                            </span>
                            {isClosed ? (
                              <span className="rounded bg-[#EFECE5] px-2 py-1 text-[11px] font-medium capitalize text-[#4A463E]">
                                {po.status}
                              </span>
                            ) : (
                              <select
                                value={po.status}
                                onChange={(e) =>
                                  handleUpdatePoStatus(po.poId, e.target.value as ProcurementOrder['status'])
                                }
                                className="rounded border border-[#DCD6C8] bg-[#FAF8F4] px-2 py-1 text-[11px] font-medium text-[#1D241E]"
                              >
                                <option value="draft">Draft</option>
                                <option value="sent">Sent</option>
                                <option value="confirmed">Confirmed</option>
                                <option value="delivered">Delivered</option>
                                <option value="cancelled">Cancelled</option>
                              </select>
                            )}
                            {po.waMeLink && !isClosed && (
                              <a
                                href={po.waMeLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#1B3B2B] hover:underline whitespace-nowrap"
                              >
                                WhatsApp <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Gardener Completion Photos & Videos */}
                {(isCompleted || proofs.length > 0) && (
                  <div className="border-t border-[#EFECE5] bg-[#FAF8F4] px-5 py-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#1B3B2B]">
                        <Camera className="h-3.5 w-3.5" />
                        Gardener Completion Photos &amp; Videos ({proofs.length})
                      </div>
                      {order.completionOtpVerifiedAt && (
                        <span className="text-[11px] text-[#5C584F] font-mono-tabular">
                          OTP verified {new Date(order.completionOtpVerifiedAt).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>

                    {order.handoverCareNotes && (
                      <p className="text-xs text-[#4A463E] bg-white border border-[#E4DFD4] rounded-lg px-3 py-2">
                        <strong className="text-[#1D241E]">Handover note:</strong> {order.handoverCareNotes}
                      </p>
                    )}

                    {proofs.length === 0 ? (
                      <p className="text-xs text-[#7A7467]">
                        No completion photos or videos were uploaded by the gardener for this order.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                        {proofs.map((proof) => (
                          <div
                            key={proof.id}
                            className="group overflow-hidden rounded-xl border border-[#E4DFD4] bg-white"
                          >
                            <div className="relative aspect-[4/3] bg-[#1D241E]">
                              {proof.mediaType === 'video' ? (
                                <video
                                  src={proof.dataUrl}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewProof({
                                      proof,
                                      orderId: order.orderId,
                                      optionTitle: order.optionTitle,
                                    })
                                  }
                                  className="block h-full w-full cursor-pointer"
                                  aria-label={`Open photo ${proof.caption || proof.fileName}`}
                                >
                                  <img
                                    src={proof.dataUrl}
                                    alt={proof.caption || proof.fileName}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                                  />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewProof({
                                    proof,
                                    orderId: order.orderId,
                                    optionTitle: order.optionTitle,
                                  })
                                }
                                aria-label={`Expand ${proof.mediaType === 'video' ? 'video' : 'photo'}`}
                                className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                              >
                                <Maximize2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 font-medium text-[#1D241E] truncate">
                                {proof.mediaType === 'video' ? (
                                  <Video className="h-3 w-3 shrink-0 text-[#C25E3A]" />
                                ) : (
                                  <Camera className="h-3 w-3 shrink-0 text-[#1B3B2B]" />
                                )}
                                <span className="truncate">
                                  {proof.caption || (proof.mediaType === 'video' ? 'Video' : 'Photo')}
                                </span>
                              </span>
                              <span className="font-mono-tabular text-[10px] text-[#7A7467] shrink-0">
                                {new Date(proof.capturedAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Assign Gardener & Send Call Sheet Modal */}
      {assignOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  Assign Gardener & Send Call Sheet
                </h3>
                <p className="text-xs text-[#5C584F]">
                  {assignOrder.orderId} · {scaleLabel(assignOrder.scale)} project · {assignOrder.optionTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignOrder(null)}
                aria-label="Close assign modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAssignSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Deadline / Visit Date</label>
                  <input
                    type="date"
                    required
                    value={deadlineDate}
                    onChange={(e) => setDeadlineDate(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Visit Slot</label>
                  <input
                    value={visitSlot}
                    onChange={(e) => setVisitSlot(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-[#4A463E]">
                  Select Gardener (matched to {scaleLabel(assignOrder.scale)} scale & availability on {deadlineDate})
                </span>
                <div className="space-y-2">
                  {gardeners.map((g) => {
                    const avail = getGardenerStatusOnDate(g.id, deadlineDate);
                    const scaleOk = scaleRank(g.maxScale) >= scaleRank(assignOrder.scale);
                    const selected = selectedGardenerId === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSelectedGardenerId(g.id)}
                        className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition ${
                          selected
                            ? 'border-[#1B3B2B] bg-[#EAF2EC]/60'
                            : 'border-[#DCD6C8] bg-white hover:bg-[#FAF8F4]'
                        }`}
                      >
                        <div>
                          <div className="font-medium text-[#1D241E]">
                            {g.name}{' '}
                            <span className="font-mono-tabular font-normal text-[#5C584F]">
                              ({g.phone})
                            </span>
                          </div>
                          <div className="mt-0.5 text-[#5C584F]">
                            Max {scaleLabel(g.maxScale)} · {g.skills.slice(0, 2).join(', ')}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                              avail === 'available'
                                ? 'bg-[#EAF2EC] text-[#1B3B2B]'
                                : avail === 'half_day'
                                  ? 'bg-[#FDF6E7] text-[#8A5A10]'
                                  : 'bg-[#FDF1EC] text-[#8F3E21]'
                            }`}
                          >
                            {avail.replace('_', ' ')}
                          </span>
                          {!scaleOk && (
                            <div className="mt-0.5 text-[10px] text-[#8F3E21]">Below project scale</div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Estimated Job Payout (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={estimatedPayout}
                    onChange={(e) => setEstimatedPayout(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 font-mono-tabular text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#4A463E]">Supervisor Notes</label>
                  <input
                    value={supervisorNotes}
                    onChange={(e) => setSupervisorNotes(e.target.value)}
                    placeholder="Gate code, call before arrival..."
                    className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-sm outline-none focus:border-[#1B3B2B]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#4A463E]">
                  Call Sheet Execution Checklist (one item per line)
                </label>
                <textarea
                  rows={4}
                  value={checklistText}
                  onChange={(e) => setChecklistText(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD6C8] px-3 py-2 text-xs outline-none focus:border-[#1B3B2B]"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setAssignOrder(null)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assignSaving || !selectedGardenerId}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {assignSaving ? 'Dispatching...' : 'Book Slot & Send Call Sheet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Call Sheet Modal */}
      {viewingCallSheetOrder && viewingCallSheetOrder.callSheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  Job Call Sheet — {viewingCallSheetOrder.callSheet.callSheetId}
                </h3>
                <p className="text-xs text-[#5C584F]">
                  Sent to {viewingCallSheetOrder.callSheet.gardenerName} ({viewingCallSheetOrder.callSheet.gardenerPhone})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingCallSheetOrder(null)}
                aria-label="Close call sheet"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="block text-[#7A7467]">Project</span>
                  <span className="font-medium text-[#1D241E]">
                    {viewingCallSheetOrder.callSheet.projectTitle}
                  </span>
                </div>
                <div>
                  <span className="block text-[#7A7467]">Visit Date & Slot</span>
                  <span className="font-mono-tabular font-medium text-[#1D241E]">
                    {viewingCallSheetOrder.callSheet.deadlineDate}
                  </span>
                  <span className="block text-[#5C584F]">{viewingCallSheetOrder.callSheet.visitSlot}</span>
                </div>
                <div className="col-span-2">
                  <span className="block text-[#7A7467]">Site & Customer</span>
                  <span className="font-medium text-[#1D241E]">
                    {viewingCallSheetOrder.callSheet.customerName} ({viewingCallSheetOrder.callSheet.customerPhone})
                  </span>
                  <span className="block text-[#5C584F]">{viewingCallSheetOrder.callSheet.siteAddress}</span>
                </div>
              </div>

              <div className="border-t border-[#EFECE5] pt-3">
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-[#7A7467]">
                  Execution Checklist
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-[#3C3933]">
                  {viewingCallSheetOrder.callSheet.checklist.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
              </div>

              <div className="border-t border-[#EFECE5] pt-3">
                <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-[#7A7467]">
                  Materials Manifest
                </div>
                <div className="space-y-1 text-xs">
                  {viewingCallSheetOrder.callSheet.materialsSummary.map((m, i) => (
                    <div key={i} className="flex justify-between">
                      <span className="text-[#3C3933]">{m.item}</span>
                      <span className="font-mono-tabular font-medium text-[#1D241E]">×{m.quantity}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[#E4DFD4] pt-4">
                <span className="font-mono-tabular text-xs font-medium text-[#1B3B2B]">
                  Est. Payout: {formatINR(viewingCallSheetOrder.callSheet.estimatedPayout)}
                </span>
                <div className="flex items-center gap-2">
                  {viewingCallSheetOrder.callSheet.waMeLink && (
                    <a
                      href={viewingCallSheetOrder.callSheet.waMeLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] px-3 py-1.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#FAF8F4]"
                    >
                      WhatsApp <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#244E39]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Split-Nursery Procurement Modal */}
      {procOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/45 p-4 backdrop-blur-[1px]">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-6 py-4">
              <div>
                <h3 className="font-display text-lg font-medium text-[#1D241E]">
                  Place Nursery Purchase Order — {procOrder.orderId}
                </h3>
                <p className="text-xs text-[#5C584F]">
                  Auto-checks primary nursery stock and splits shortfalls to backup nurseries before deadline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProcOrder(null)}
                aria-label="Close procurement modal"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitProcurement} className="overflow-y-auto px-6 py-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-[#4A463E]">Delivery Deadline</label>
                  <input
                    type="date"
                    required
                    value={procDeadline}
                    onChange={(e) => setProcDeadline(e.target.value)}
                    className="rounded-lg border border-[#DCD6C8] px-3 py-1.5 font-mono-tabular text-xs outline-none focus:border-[#1B3B2B]"
                  />
                </div>
                <button
                  type="button"
                  onClick={addSplitSupplierAllocation}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD6C8] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#1B3B2B] hover:bg-[#EFECE5]"
                >
                  <Split className="h-3.5 w-3.5" />
                  Add Split Backup Nursery
                </button>
              </div>

              <div className="space-y-4">
                {allocations.map((alloc, aIdx) => (
                  <div
                    key={aIdx}
                    className="rounded-xl border border-[#E4DFD4] bg-[#FCFBF8] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            alloc.isSplitFallback
                              ? 'bg-[#FDF1EC] text-[#8F3E21]'
                              : 'bg-[#EAF2EC] text-[#1B3B2B]'
                          }`}
                        >
                          {alloc.isSplitFallback ? 'Split Fallback PO' : 'Primary PO'}
                        </span>
                        <select
                          value={alloc.nurseryContractId}
                          onChange={(e) =>
                            setAllocations((prev) =>
                              prev.map((row, idx) =>
                                idx === aIdx ? { ...row, nurseryContractId: e.target.value } : row
                              )
                            )
                          }
                          className="min-w-[240px] rounded-lg border border-[#DCD6C8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1D241E]"
                        >
                          {contracts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nurseryName} ({c.discountPercent}% off · {c.paymentTerms})
                            </option>
                          ))}
                        </select>
                      </div>
                      {allocations.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAllocations((prev) => prev.filter((_, idx) => idx !== aIdx))
                          }
                          aria-label="Remove supplier split"
                          className="text-[#7A7467] hover:text-[#8F3E21]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {alloc.items.map((item, iIdx) => (
                        <div key={iIdx} className="grid grid-cols-12 gap-2 items-center">
                          <input
                            value={item.item}
                            onChange={(e) =>
                              setAllocations((prev) =>
                                prev.map((a, idx) =>
                                  idx === aIdx
                                    ? {
                                        ...a,
                                        items: a.items.map((it, j) =>
                                          j === iIdx ? { ...it, item: e.target.value } : it
                                        ),
                                      }
                                    : a
                                )
                              )
                            }
                            placeholder="Plant / material name"
                            className="col-span-5 rounded-lg border border-[#DCD6C8] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#1B3B2B]"
                          />
                          <select
                            value={item.category}
                            onChange={(e) =>
                              setAllocations((prev) =>
                                prev.map((a, idx) =>
                                  idx === aIdx
                                    ? {
                                        ...a,
                                        items: a.items.map((it, j) =>
                                          j === iIdx
                                            ? {
                                                ...it,
                                                category: e.target.value as ProcurementLineItem['category'],
                                              }
                                            : it
                                        ),
                                      }
                                    : a
                                )
                              )
                            }
                            className="col-span-3 rounded-lg border border-[#DCD6C8] bg-white px-2 py-1.5 text-xs"
                          >
                            {NURSERY_ITEM_CATEGORIES.map((c) => (
                              <option key={c.value} value={c.value}>{c.label}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) =>
                              setAllocations((prev) =>
                                prev.map((a, idx) =>
                                  idx === aIdx
                                    ? {
                                        ...a,
                                        items: a.items.map((it, j) =>
                                          j === iIdx ? { ...it, quantity: e.target.value } : it
                                        ),
                                      }
                                    : a
                                )
                              )
                            }
                            placeholder="Qty"
                            className="col-span-1 rounded-lg border border-[#DCD6C8] bg-white px-2 py-1.5 font-mono-tabular text-xs"
                          />
                          <input
                            type="number"
                            min="0"
                            value={item.unitPrice}
                            onChange={(e) =>
                              setAllocations((prev) =>
                                prev.map((a, idx) =>
                                  idx === aIdx
                                    ? {
                                        ...a,
                                        items: a.items.map((it, j) =>
                                          j === iIdx ? { ...it, unitPrice: e.target.value } : it
                                        ),
                                      }
                                    : a
                                )
                              )
                            }
                            placeholder="₹"
                            className="col-span-2 rounded-lg border border-[#DCD6C8] bg-white px-2 py-1.5 font-mono-tabular text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setAllocations((prev) =>
                                prev.map((a, idx) =>
                                  idx === aIdx
                                    ? { ...a, items: a.items.filter((_, j) => j !== iIdx) }
                                    : a
                                )
                              )
                            }
                            aria-label="Remove material row"
                            className="col-span-1 flex justify-center text-[#7A7467] hover:text-[#8F3E21]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <input
                      value={alloc.notes}
                      onChange={(e) =>
                        setAllocations((prev) =>
                          prev.map((a, idx) =>
                            idx === aIdx ? { ...a, notes: e.target.value } : a
                          )
                        )
                      }
                      placeholder="Order notes for this nursery"
                      className="w-full rounded-lg border border-[#DCD6C8] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#1B3B2B]"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-[#E4DFD4] pt-4">
                <button
                  type="button"
                  onClick={() => setProcOrder(null)}
                  className="rounded-lg border border-[#DCD6C8] px-4 py-2 text-sm font-medium text-[#4A463E] hover:bg-[#FAF8F4]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={procSaving}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B3B2B] px-4 py-2 text-sm font-medium text-white hover:bg-[#244E39] disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {procSaving
                    ? 'Sending PO...'
                    : `Send ${allocations.length} Purchase Order${allocations.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Completion Photo / Video Lightbox */}
      {previewProof && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D241E]/80 p-4 backdrop-blur-xs"
          onClick={() => setPreviewProof(null)}
        >
          <div
            className="w-full max-w-3xl overflow-hidden rounded-2xl border border-[#E4DFD4] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4DFD4] bg-[#FAF8F4] px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="font-display text-base font-medium text-[#1D241E] truncate">
                  {previewProof.proof.caption || (previewProof.proof.mediaType === 'video' ? 'Completion Video' : 'Completion Photo')}
                </h3>
                <p className="text-[11px] text-[#5C584F] truncate">
                  {previewProof.orderId} · {previewProof.optionTitle} ·{' '}
                  <span className="font-mono-tabular">
                    {new Date(previewProof.proof.capturedAt).toLocaleString('en-IN')}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewProof(null)}
                aria-label="Close media preview"
                className="rounded-lg p-1.5 text-[#5C584F] hover:bg-[#EFECE5] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-[#111612] flex items-center justify-center max-h-[75vh]">
              {previewProof.proof.mediaType === 'video' ? (
                <video
                  src={previewProof.proof.dataUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[75vh] w-full object-contain"
                />
              ) : (
                <img
                  src={previewProof.proof.dataUrl}
                  alt={previewProof.proof.caption || previewProof.proof.fileName}
                  referrerPolicy="no-referrer"
                  className="max-h-[75vh] w-full object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
