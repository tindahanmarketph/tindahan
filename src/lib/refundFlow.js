/*
 * Parcours de remboursement après « I have a problem » (SIMULÉ en bêta).
 *
 *   1. Problem reported       -> TindaHan examine les preuves (statut : refund_requested)
 *   2. Refund approved        -> l'acheteur doit renvoyer le produit
 *   3. Return parcel dropped off  -> nouveau suivi (numéro TH-RT-...)
 *   4. Return in transit
 *   5. Return received by seller  -> TindaHan contrôle l'article
 *   6. Refund released        -> statut « refunded », crédit sur le portefeuille de l'acheteur
 *   (Refund declined          -> statut « completed », le vendeur est payé)
 *
 * Aucune colonne ni statut supplémentaire en base : l'étape se déduit des
 * événements de suivi (order_tracking_events) déjà enregistrés.
 */

export const REFUND_EVENT = {
  approved: "Refund approved - return the item",
  declined: "Refund declined",
  returnDropped: "Return parcel dropped off",
  returnTransit: "Return in transit",
  returnReceived: "Return received by seller",
  released: "Refund released"
};

export const RETURN_DEADLINE_DAYS = 7;

const RANK = {
  review: 0,
  approved: 1,
  return_shipped: 2,
  return_in_transit: 3,
  return_received: 4,
  refunded: 5
};

function eventTitles(order) {
  return new Set((order?.trackingEvents || []).map((event) => event.title));
}

/** Étape du remboursement, ou null si la commande n'est pas dans ce parcours. */
export function getRefundStage(order) {
  const status = String(order?.status || "");
  const titles = eventTitles(order);

  if (titles.has(REFUND_EVENT.declined)) return "declined";

  const inRefund = status === "refund_requested" || status === "refunded";
  if (!inRefund) return null;

  if (status === "refunded" || titles.has(REFUND_EVENT.released)) return "refunded";
  if (titles.has(REFUND_EVENT.returnReceived)) return "return_received";
  if (titles.has(REFUND_EVENT.returnTransit)) return "return_in_transit";
  if (titles.has(REFUND_EVENT.returnDropped)) return "return_shipped";
  if (titles.has(REFUND_EVENT.approved)) return "approved";

  return "review";
}

export function isRefundOrder(order) {
  return getRefundStage(order) !== null;
}

export function getRefundRank(stage) {
  return RANK[stage] ?? -1;
}

export function newReturnTrackingNumber() {
  const digits = Array.from({ length: 12 }, () => Math.floor(Math.random() * 10)).join("");
  return `TH-RT-${digits}`;
}

/** Numéro de suivi du colis RETOUR (stocké dans la description de l'événement). */
export function getReturnTrackingNumber(order) {
  const event = (order?.trackingEvents || []).find(
    (item) => item.title === REFUND_EVENT.returnDropped
  );
  const match = String(event?.description || "").match(/TH-RT-\d+/);
  return match ? match[0] : "";
}

export function getReturnDeadline(order) {
  const event = (order?.trackingEvents || []).find(
    (item) => item.title === REFUND_EVENT.approved
  );
  const base = event?.date ? new Date(event.date) : new Date();
  base.setDate(base.getDate() + RETURN_DEADLINE_DAYS);
  return base.toISOString();
}

/** Textes affichés selon l'étape et le rôle. */
export function getRefundCopy(stage, role = "buyer") {
  const buyer = role === "buyer";

  switch (stage) {
    case "review":
      return {
        label: "Refund under review",
        title: "TindaHan is reviewing your report",
        text: buyer
          ? "Our team checks your photos and explanation. The payment stays protected. You will be told here as soon as there is a decision."
          : "The buyer reported a problem. TindaHan is checking the evidence. The payment stays protected and nothing is required from you yet."
      };
    case "approved":
      return {
        label: "Return the item",
        title: "Refund approved: return the item",
        text: buyer
          ? `TindaHan approved your refund. Send the item back within ${RETURN_DEADLINE_DAYS} days. You are refunded once the seller has received it.`
          : "TindaHan approved the buyer's refund. The buyer must now send the item back to you. Your payment stays on hold."
      };
    case "return_shipped":
      return {
        label: "Return dropped off",
        title: "Return parcel dropped off",
        text: buyer
          ? "Your return parcel was dropped off. Follow it with the return tracking number below."
          : "The buyer dropped off the return parcel. Tracking is available below."
      };
    case "return_in_transit":
      return {
        label: "Return in transit",
        title: "Return parcel on its way",
        text: buyer
          ? "Your return parcel is on its way to the seller."
          : "The return parcel is on its way to you. Check the item when it arrives."
      };
    case "return_received":
      return {
        label: "Return received",
        title: "Return received: final check",
        text: buyer
          ? "The seller received the item. TindaHan makes a last check, then releases your refund."
          : "You received the returned item. TindaHan makes a last check before releasing the refund to the buyer."
      };
    case "refunded":
      return {
        label: "Refunded",
        title: "Refund released",
        text: buyer
          ? "Your refund was sent to your TindaHan wallet (simulated during the beta)."
          : "The refund was released to the buyer. This order is closed."
      };
    case "declined":
      return {
        label: "Refund declined",
        title: "Refund declined",
        text: buyer
          ? "TindaHan did not find enough evidence to approve this refund. The order is closed and the payment is released to the seller."
          : "TindaHan declined the buyer's refund request. The order is closed and your payment is released."
      };
    default:
      return null;
  }
}

/** Étapes de la barre de progression. */
export const REFUND_STEPS = [
  { id: "review", label: "Review", doneAt: 1 },
  { id: "ship", label: "Return sent", doneAt: 2 },
  { id: "received", label: "Received", doneAt: 4 },
  { id: "refund", label: "Refund", doneAt: 5 }
];
