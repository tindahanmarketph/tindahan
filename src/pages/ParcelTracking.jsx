import {
  Check,
  ChevronLeft,
  Clock,
  MessageSquare,
  PackageCheck,
  ShieldCheck,
  Truck,
  X
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  approveRefundRequest,
  completeOrder,
  confirmReturnDropOff,
  declineRefundRequest,
  formatOrderDate,
  formatOrderDateTime,
  getOrderById,
  markParcelDelivered,
  markParcelInTransit,
  markParcelReadyForPickup,
  markReturnInTransit,
  markReturnReceived,
  notifyHomeDeliveryTomorrow,
  releaseRefund,
  requestOrderRefund
} from "../lib/orders";
import {
  REFUND_STEPS,
  RETURN_DEADLINE_DAYS,
  getRefundCopy,
  getRefundRank,
  getRefundStage,
  getReturnDeadline,
  getReturnTrackingNumber
} from "../lib/refundFlow";

const TRACKING_VISIBLE_STATUSES = [
  "dropped_off",
  "in_transit",
  "ready_for_pickup",
  "delivery_scheduled",
  "delivered",
  "completed",
  "refund_requested",
  "refunded"
];

function getReadableStatus(status) {
  const labels = {
    paid_waiting_seller: "Waiting for seller to ship",
    label_downloaded: "Shipping label downloaded",
    courier_pickup_scheduled: "Courier pick-up scheduled",
    dropped_off: "Order shipped",
    in_transit: "Parcel in transit",
    ready_for_pickup: "Parcel arrived",
    delivery_scheduled: "Delivery scheduled",
    delivered: "Parcel delivered",
    completed: "Order completed",
    refund_requested: "Problem reported",
    cancelled: "Cancelled"
  };

  return labels[status] || "Tracking active";
}

function canTrackParcel(order) {
  return TRACKING_VISIBLE_STATUSES.includes(order?.status);
}

function canSellerPrepareShipment(order) {
  return [
    "paid_waiting_seller",
    "label_downloaded",
    "courier_pickup_scheduled"
  ].includes(order?.status);
}

function getBuyerReviewDeadline(order) {
  const baseDate =
    order?.estimatedDeliveryEnd ||
    order?.estimatedDeliveryStart ||
    order?.updatedAt ||
    new Date().toISOString();

  const deadline = new Date(baseDate);
  deadline.setDate(deadline.getDate() + 2);

  return deadline.toISOString();
}

function getPickupPointText(order) {
  if (order?.status !== "ready_for_pickup") return "";

  const carrier = order?.carrier || "the selected pick-up point";

  return `Your parcel is waiting at ${carrier}.`;
}

function getCleanTrackingDescription(description) {
  if (!description) return "";

  if (typeof description !== "string") {
    return "";
  }

  const trimmedDescription = description.trim();

  if (!trimmedDescription) return "";

  if (
    (trimmedDescription.startsWith("{") && trimmedDescription.endsWith("}")) ||
    trimmedDescription.includes('"reason"') ||
    trimmedDescription.includes('"details"')
  ) {
    try {
      const parsed = JSON.parse(trimmedDescription);
      const reason = parsed.reason || "Issue reported";
      const details = parsed.details || "";

      if (details) {
        return `The buyer reported a problem: ${reason}. ${details}`;
      }

      return `The buyer reported a problem: ${reason}. TindaHan will review the evidence.`;
    } catch {
      return "The buyer reported a problem with this order. TindaHan will review the evidence.";
    }
  }

  return description;
}

export default function ParcelTracking() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [order, setOrder] = useState(null);
  const [loadingOrder, setLoadingOrder] = useState(true);
  const [loadingAction, setLoadingAction] = useState("");
  const [showInstructions, setShowInstructions] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [showReceivedModal, setShowReceivedModal] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function loadOrder() {
      setLoadingOrder(true);

      try {
        const loadedOrder = await Promise.race([
          getOrderById(orderId),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("tracking-timeout")), 8000)
          )
        ]);

        if (mounted) {
          setOrder(loadedOrder);
          setInstructions(loadedOrder?.deliveryInstructions || "");
        }
      } catch (error) {
        console.error("Tracking order loading error:", error);

        if (mounted) {
          setOrder(null);
        }
      } finally {
        if (mounted) {
          setLoadingOrder(false);
        }
      }
    }

    loadOrder();

    return () => {
      mounted = false;
    };
  }, [orderId]);

  const isSeller = useMemo(() => {
    return Boolean(
      user?.id &&
        order?.sellerId &&
        String(user.id) === String(order.sellerId)
    );
  }, [user?.id, order?.sellerId]);

  const isBuyer = useMemo(() => {
    return Boolean(
      user?.id &&
        order?.buyerId &&
        String(user.id) === String(order.buyerId)
    );
  }, [user?.id, order?.buyerId]);

  const trackingAvailable = canTrackParcel(order);
  const refundStage = useMemo(() => getRefundStage(order), [order]);
  const returnTrackingNumber = useMemo(
    () => getReturnTrackingNumber(order),
    [order]
  );

  const orderedEvents = useMemo(() => {
    return [...(order?.trackingEvents || [])];
  }, [order?.trackingEvents]);

  const buyerReviewDeadline = useMemo(() => {
    return getBuyerReviewDeadline(order);
  }, [order]);

  async function refreshOrder(updatedOrder = null) {
    if (updatedOrder) {
      setOrder(updatedOrder);
      return updatedOrder;
    }

    const freshOrder = await getOrderById(orderId);
    setOrder(freshOrder);
    return freshOrder;
  }

  async function handleInTransit() {
    if (!order?.id || loadingAction) return;

    setLoadingAction("in_transit");

    try {
      const updatedOrder = await markParcelInTransit(order.id);
      await refreshOrder(updatedOrder);
    } catch (error) {
      console.error("In transit update error:", error);
      alert(error.message || "Unable to update parcel status.");
    } finally {
      setLoadingAction("");
    }
  }

  async function handleReadyForPickup() {
    if (!order?.id || loadingAction) return;

    setLoadingAction("ready_for_pickup");

    try {
      const updatedOrder = await markParcelReadyForPickup(order.id);
      await refreshOrder(updatedOrder);
    } catch (error) {
      console.error("Ready for pickup update error:", error);
      alert(error.message || "Unable to update parcel status.");
    } finally {
      setLoadingAction("");
    }
  }

  async function handleDeliveryTomorrow() {
    if (!order?.id || loadingAction) return;

    setLoadingAction("delivery_tomorrow");

    try {
      const updatedOrder = await notifyHomeDeliveryTomorrow(order.id);
      await refreshOrder(updatedOrder);
    } catch (error) {
      console.error("Delivery update error:", error);
      alert(error.message || "Unable to update parcel status.");
    } finally {
      setLoadingAction("");
    }
  }

  async function handleDelivered() {
    if (!order?.id || loadingAction) return;

    setLoadingAction("delivered");

    try {
      const updatedOrder = await markParcelDelivered(order.id);
      await refreshOrder(updatedOrder);
    } catch (error) {
      console.error("Delivered update error:", error);
      alert(error.message || "Unable to update parcel status.");
    } finally {
      setLoadingAction("");
    }
  }

  async function handleCompleteOrder() {
    if (!order?.id || loadingAction) return;

    setLoadingAction("complete");

    try {
      const updatedOrder = await completeOrder(order.id);
      await refreshOrder(updatedOrder);
      setShowReceivedModal(false);
    } catch (error) {
      console.error("Complete order error:", error);
      alert(error.message || "Unable to complete this order.");
    } finally {
      setLoadingAction("");
    }
  }

  async function runRefundAction(key, action) {
    if (!order?.id || loadingAction) return;

    setLoadingAction(key);

    try {
      const updatedOrder = await action(order.id);
      await refreshOrder(updatedOrder);
    } catch (error) {
      console.error("Refund step error:", error);
      alert(error.message || "Unable to update this refund.");
    } finally {
      setLoadingAction("");
    }
  }

  function getSimulationStep() {
    switch (refundStage) {
      case "review":
        return {
          hint: "In the live app, TindaHan reviews the photos and explanation. Choose the decision:",
          actions: [
            { key: "approve", label: "Simulate: TindaHan approves the refund", run: approveRefundRequest, primary: true },
            { key: "decline", label: "Simulate: TindaHan declines", run: declineRefundRequest }
          ]
        };
      case "approved":
        if (isBuyer) return null;
        return {
          hint: "Testing as the seller? Simulate the buyer dropping off the return parcel:",
          actions: [
            { key: "return_drop_sim", label: "Simulate: buyer drops off the return parcel", run: confirmReturnDropOff, primary: true }
          ]
        };
      case "return_shipped":
        return {
          hint: "The carrier scans the return parcel.",
          actions: [
            { key: "return_transit", label: "Simulate: return in transit", run: markReturnInTransit, primary: true }
          ]
        };
      case "return_in_transit":
        return {
          hint: "The return parcel reaches the seller.",
          actions: [
            { key: "return_received", label: "Simulate: seller receives the return", run: markReturnReceived, primary: true }
          ]
        };
      case "return_received":
        return {
          hint: "TindaHan checks the item, then releases the refund.",
          actions: [
            { key: "release", label: "Simulate: TindaHan releases the refund", run: releaseRefund, primary: true }
          ]
        };
      default:
        return null;
    }
  }

  function renderRefundSection() {
    const role = isBuyer ? "buyer" : "seller";
    const copy = getRefundCopy(refundStage, role);
    const rank = getRefundRank(refundStage);
    const declined = refundStage === "declined";
    const simulation = getSimulationStep();

    return (
      <section className="refund-flow-card">
        <div className="refund-flow-head">
          <ShieldCheck size={22} />

          <div>
            <strong>{copy.title}</strong>
            <p>{copy.text}</p>
          </div>
        </div>

        {!declined && (
          <ol className="refund-flow-steps" aria-label="Refund progress">
            {REFUND_STEPS.map((step, index) => {
              const done = rank >= step.doneAt;
              const current =
                !done && (index === 0 || rank >= REFUND_STEPS[index - 1].doneAt);

              return (
                <li
                  key={step.id}
                  className={done ? "done" : current ? "current" : ""}
                >
                  <span>{done ? <Check size={14} /> : index + 1}</span>
                  {step.label}
                </li>
              );
            })}
          </ol>
        )}

        {returnTrackingNumber && (
          <div className="refund-flow-tracking">
            <Truck size={18} />
            <p>
              Return tracking · {order.carrier || "J&T Express"}
              <strong>{returnTrackingNumber}</strong>
            </p>
          </div>
        )}

        {refundStage === "approved" && (
          <p className="refund-flow-deadline">
            Return the item before {formatOrderDate(getReturnDeadline(order))}
          </p>
        )}

        {isBuyer && refundStage === "approved" && (
          <div className="refund-flow-instructions">
            <strong>How to return the item</strong>

            <ul>
              <li>Pack the item as you received it, with all its accessories.</li>
              <li>Drop it at any {order.carrier || "J&T Express"} branch within {RETURN_DEADLINE_DAYS} days.</li>
              <li>Then tap the button below to get your return tracking number.</li>
            </ul>

            <button
              type="button"
              className="parcel-primary-button"
              disabled={Boolean(loadingAction)}
              onClick={() => runRefundAction("return_drop", confirmReturnDropOff)}
            >
              {loadingAction === "return_drop"
                ? "Creating return tracking..."
                : "I dropped off the parcel"}
            </button>
          </div>
        )}

        {simulation && (
          <div className="refund-sim-box">
            <span>Beta simulation · TindaHan team</span>
            <p>{simulation.hint}</p>

            {simulation.actions.map((action) => (
              <button
                key={action.key}
                type="button"
                className={
                  action.primary ? "parcel-primary-button" : "parcel-outline-button"
                }
                disabled={Boolean(loadingAction)}
                onClick={() => runRefundAction(action.key, action.run)}
              >
                {loadingAction === action.key ? "Updating..." : action.label}
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }

  function handleSaveInstructions() {
    const savedOrder = {
      ...order,
      deliveryInstructions: instructions,
      updatedAt: new Date().toISOString()
    };

    setOrder(savedOrder);
    setShowInstructions(false);
  }

  function renderTrackingEvent(event, index) {
    const cleanDescription = getCleanTrackingDescription(event.description);

    return (
      <div className="parcel-timeline-item" key={event.id || index}>
        <div className="parcel-timeline-marker">
          <Check size={18} />
        </div>

        <div>
          <strong>{event.title}</strong>
          {cleanDescription && <p>{cleanDescription}</p>}
          <span>{formatOrderDateTime(event.date)}</span>
        </div>
      </div>
    );
  }

  function renderBuyerPendingSummaryCard() {
    return (
      <section className="parcel-order-summary-card">
        <div className="parcel-order-product-row">
          <div className="parcel-order-product-image">
            {order.listingPhoto ? (
              <img src={order.listingPhoto} alt={order.listingTitle} />
            ) : (
              <PackageCheck size={30} />
            )}
          </div>

          <div className="parcel-order-product-info">
            <strong>{order.listingTitle}</strong>
            <span>₱{Number(order.total || 0).toLocaleString("en-PH")}</span>
          </div>
        </div>

        <div className="parcel-order-status-row">
          <div className="parcel-order-status-icon">
            <ShieldCheck size={18} />
          </div>

          <div>
            <strong>Purchase successful</strong>
            <p>
              Your purchase is confirmed. The seller must send the parcel before{" "}
              {formatOrderDate(order.maxShippingDate)}. Tracking will become
              available once the seller drops off the parcel.
            </p>
          </div>
        </div>
      </section>
    );
  }

  function renderBuyerReviewCard() {
    const pickupPointText = getPickupPointText(order);
    const isRefundRequested = order.status === "refund_requested";

    if (isRefundRequested) {
      return (
        <section className="buyer-vinted-order-card">
          <strong>Problem reported</strong>

          <p>
            Your report has been sent. The payment remains protected while
            TindaHan reviews the case.
          </p>
        </section>
      );
    }

    if (order.status === "ready_for_pickup") {
      return (
        <section className="buyer-vinted-order-card">
          <strong>Your parcel has arrived!</strong>

          <p>
            {pickupPointText ||
              "Your parcel is waiting at the selected pick-up point."}
          </p>

          <button
            type="button"
            className="parcel-primary-button"
            onClick={() => setShowReceivedModal(true)}
          >
            Item received
          </button>

          <button
            type="button"
            className="vinted-problem-button"
            onClick={() => navigate(`/refund-request/${order.id}`)}
          >
            I have a problem
          </button>
        </section>
      );
    }

    if (order.status === "delivered") {
      return (
        <section className="buyer-vinted-order-card">
          <strong>
            Check your order before {formatOrderDate(buyerReviewDeadline)}
          </strong>

          <p>
            If your order matches its description, confirm that everything is
            okay. Report a problem if it does not match what you expected.
          </p>

          <button
            type="button"
            className="parcel-primary-button"
            onClick={() => setShowReceivedModal(true)}
          >
            Everything is OK
          </button>

          <button
            type="button"
            className="vinted-problem-button"
            onClick={() => navigate(`/refund-request/${order.id}`)}
          >
            I have a problem
          </button>
        </section>
      );
    }

    if (
      order.status === "delivery_scheduled" ||
      order.status === "in_transit" ||
      order.status === "dropped_off"
    ) {
      return (
        <section className="buyer-vinted-order-card">
          <strong>{getReadableStatus(order.status)}</strong>

          <p>
            Your parcel is on its way. You will be able to confirm the order or
            report a problem once the parcel has been delivered or is ready for
            pick-up.
          </p>
        </section>
      );
    }

    return null;
  }

  if (loadingOrder) {
    return (
      <main className="parcel-tracking-page">
        <header className="parcel-tracking-header">
          <button type="button" onClick={() => navigate(-1)}>
            <ChevronLeft size={28} />
          </button>

          <h1>Track parcel</h1>

          <span />
        </header>

        <section className="parcel-tracking-empty">
          <h2>Loading tracking...</h2>
          <p>Please wait a moment.</p>
        </section>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="parcel-tracking-page">
        <header className="parcel-tracking-header">
          <button type="button" onClick={() => navigate(-1)}>
            <ChevronLeft size={28} />
          </button>

          <h1>Track parcel</h1>

          <span />
        </header>

        <section className="parcel-tracking-empty">
          <h2>Tracking unavailable</h2>
          <p>This order could not be found.</p>
        </section>
      </main>
    );
  }

  if (isBuyer && !trackingAvailable && order.deliveryMethod !== "meetup") {
    return (
      <main className="parcel-tracking-page">
        <header className="parcel-tracking-header">
          <button type="button" onClick={() => navigate(-1)} aria-label="Go back">
            <ChevronLeft size={28} />
          </button>

          <h1>Order update</h1>

          <span />
        </header>

        {renderBuyerPendingSummaryCard()}

        <section className="parcel-tracking-timeline muted">
          <h3>Order information</h3>

          <div className="parcel-timeline-list">
            {orderedEvents.map(renderTrackingEvent)}
          </div>
        </section>

        <section className="parcel-conversation-link">
          <button type="button" onClick={() => navigate("/messages")}>
            <MessageSquare size={18} />
            Open conversation
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="parcel-tracking-page">
      <header className="parcel-tracking-header">
        <button type="button" onClick={() => navigate(-1)} aria-label="Go back">
          <ChevronLeft size={28} />
        </button>

        <h1>{trackingAvailable ? "Track parcel" : "Seller shipping"}</h1>

        <span />
      </header>

      {!isBuyer && (
        <section className="parcel-tracking-help-card">
          <ShieldCheck size={20} />
          <p>
            {trackingAvailable
              ? "For more information, check your carrier page or follow updates from your TindaHan conversation."
              : `The buyer has paid. Deposit the parcel before ${formatOrderDate(
                  order.maxShippingDate
                )}. Tracking will start after drop-off.`
            }
          </p>
        </section>
      )}

      {isBuyer && trackingAvailable && !refundStage && order.deliveryMethod !== "meetup" ? (
        renderBuyerReviewCard()
      ) : (
        <>
          <section className="parcel-tracking-hero">
            <span>
              {refundStage
                ? getRefundCopy(refundStage, isBuyer ? "buyer" : "seller").label
                : getReadableStatus(order.status)}
            </span>

            {refundStage ? (
              <>
                <h2>
                  {getRefundCopy(refundStage, isBuyer ? "buyer" : "seller").title}
                </h2>

                <div className="parcel-tracking-number">
                  <Truck size={18} />
                  <p>
                    {returnTrackingNumber
                      ? "Return tracking"
                      : `${order.carrier || "J&T Express"} · original parcel`}
                    <strong>{returnTrackingNumber || order.trackingNumber}</strong>
                  </p>
                </div>
              </>
            ) : trackingAvailable ? (
              <>
                <h2>
                  Estimated delivery
                  <br />
                  {formatOrderDate(order.estimatedDeliveryStart)} -{" "}
                  {formatOrderDate(order.estimatedDeliveryEnd)}
                </h2>

                <div className="parcel-tracking-number">
                  <Truck size={18} />
                  <p>
                    {order.carrier || "J&T Express"}
                    <strong>{order.trackingNumber}</strong>
                  </p>
                </div>
              </>
            ) : (
              <>
                <h2>
                  Ship before
                  <br />
                  {formatOrderDate(order.maxShippingDate)}
                </h2>

                <div className="parcel-tracking-number inactive">
                  <Clock size={18} />
                  <p>
                    Tracking not active yet
                    <strong>Deposit the parcel first</strong>
                  </p>
                </div>
              </>
            )}
          </section>

          <section className="parcel-tracking-product">
            <div className="parcel-tracking-product-image">
              {order.listingPhoto ? (
                <img src={order.listingPhoto} alt={order.listingTitle} />
              ) : (
                <PackageCheck size={30} />
              )}
            </div>

            <div>
              <strong>{order.listingTitle}</strong>
              <p>₱{Number(order.total || 0).toLocaleString("en-PH")}</p>
            </div>
          </section>
        </>
      )}

      {isSeller && !trackingAvailable && order.deliveryMethod !== "meetup" && (
        <section className="parcel-seller-deadline">
          <Clock size={20} />

          <div>
            <strong>Your item has been sold</strong>
            <p>
              You have until {formatOrderDate(order.maxShippingDate)} to ship
              this parcel.
            </p>
          </div>
        </section>
      )}

      {refundStage && renderRefundSection()}

      <section className="parcel-tracking-timeline">
        <h3>{trackingAvailable ? "Tracking information" : "Order information"}</h3>

        <div className="parcel-timeline-list">
          {orderedEvents.map(renderTrackingEvent)}
        </div>
      </section>

      {isSeller && order.deliveryMethod !== "meetup" && (
        <section className="parcel-actions-panel">
          <h3>Seller actions</h3>

          {canSellerPrepareShipment(order) && (
            <button
              type="button"
              className="parcel-primary-button"
              onClick={() => navigate(`/shipping-label/${order.id}`)}
            >
              Download shipping label
            </button>
          )}

          {order.status === "dropped_off" && (
            <button
              type="button"
              className="parcel-outline-button"
              disabled={Boolean(loadingAction)}
              onClick={handleInTransit}
            >
              Simulate parcel in transit
            </button>
          )}

          {order.status === "in_transit" && order.deliveryMethod === "pickup" && (
            <button
              type="button"
              className="parcel-outline-button"
              disabled={Boolean(loadingAction)}
              onClick={handleReadyForPickup}
            >
              Simulate ready for pick-up
            </button>
          )}

          {order.status === "in_transit" && order.deliveryMethod !== "pickup" && (
            <button
              type="button"
              className="parcel-outline-button"
              disabled={Boolean(loadingAction)}
              onClick={handleDeliveryTomorrow}
            >
              Simulate delivery tomorrow
            </button>
          )}

          {order.status === "delivery_scheduled" && (
            <button
              type="button"
              className="parcel-outline-button"
              disabled={Boolean(loadingAction)}
              onClick={handleDelivered}
            >
              {loadingAction === "delivered"
                ? "Confirming..."
                : "Simulate parcel delivered"}
            </button>
          )}

          {["delivered", "ready_for_pickup"].includes(order.status) && (
            <button
              type="button"
              className="parcel-outline-button"
              disabled={Boolean(loadingAction)}
              onClick={() =>
                runRefundAction("sim_report", (id) =>
                  requestOrderRefund(id, {
                    reason: "Item not as described",
                    details: "Beta simulation: problem reported on behalf of the buyer.",
                    photosCount: 1,
                    returnMethod: "to_be_selected_after_review",
                    returnPoint: null
                  })
                )
              }
            >
              {loadingAction === "sim_report"
                ? "Reporting..."
                : "Simulate: buyer reports a problem (beta)"}
            </button>
          )}

          {!canSellerPrepareShipment(order) &&
            !["dropped_off", "in_transit", "delivery_scheduled", "delivered", "ready_for_pickup"].includes(
              order.status
            ) && (
              <p className="refund-status-note">
                No seller action is required for this order at the moment.
              </p>
            )}
        </section>
      )}

      <section className="parcel-conversation-link">
        <button type="button" onClick={() => navigate("/messages")}>
          <MessageSquare size={18} />
          Open conversation
        </button>
      </section>

      {showInstructions && (
        <div className="parcel-modal-overlay">
          <section className="parcel-bottom-sheet">
            <button
              type="button"
              className="parcel-sheet-close"
              onClick={() => setShowInstructions(false)}
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <h2>Delivery instructions</h2>

            <p>Add details to help the courier deliver your parcel safely.</p>

            <textarea
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              placeholder="Example: call me before arrival, leave at guard house, gate color..."
            />

            <button type="button" onClick={handleSaveInstructions}>
              Save instructions
            </button>

            <button
              type="button"
              className="parcel-sheet-secondary"
              onClick={() => setShowInstructions(false)}
            >
              Cancel
            </button>
          </section>
        </div>
      )}

      {showReceivedModal && (
        <div className="parcel-modal-overlay">
          <section className="parcel-bottom-sheet order-acceptance-sheet">
            <button
              type="button"
              className="parcel-sheet-close"
              onClick={() => setShowReceivedModal(false)}
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div className="order-acceptance-illustration" aria-hidden="true">
              <div className="order-acceptance-person">
                <div className="person-hair" />
                <div className="person-head" />
                <div className="person-body" />
                <div className="person-phone" />
              </div>

              <div className="order-acceptance-box" />
            </div>

            <h2>Confirm order acceptance</h2>

            <p>
              Your payment will be released to the seller and you will no longer
              be able to request a refund or return the order.
            </p>

            <button
              type="button"
              disabled={Boolean(loadingAction)}
              onClick={handleCompleteOrder}
            >
              {loadingAction === "complete" ? "Confirming..." : "Accept order"}
            </button>

            <button
              type="button"
              className="parcel-sheet-secondary"
              onClick={() => setShowReceivedModal(false)}
            >
              No, go back
            </button>
          </section>
        </div>
      )}
    </main>
  );
}