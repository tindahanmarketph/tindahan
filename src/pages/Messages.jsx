import { formatOfferExpiry, getOfferEffectiveStatus } from "../lib/offers";
import { markConversationSeen, useUnreadConversationIds } from "../lib/unreadMessages";
import { getRefundCopy, getRefundStage } from "../lib/refundFlow";
import {
  Bell,
  Camera,
  Check,
  ChevronLeft,
  Download,
  Info,
  MapPin,
  PackageCheck,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Truck,
  Users,
  X
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  fetchConversationsForUser,
  fetchMessagesForConversation,
  formatRealtimePrice,
  getOrCreateConversationFromListingId,
  hideConversationForUser,
  removeRealtimeChannel,
  sendTextMessage,
  subscribeToConversationMessages,
  subscribeToUserConversations,
  updateOfferStatus
} from "../lib/tindahanRealtime";
import {
  completeOrder,
  formatOrderDate,
  formatTindaHanPrice,
  getOrderById,
  updateMeetupChangeStatus
} from "../lib/orders";
import { createReview, getReviewForOrder } from "../lib/reviews";

const MESSAGES_SAFETY_STORAGE_KEY = "tindahan_messages_safety_hidden";

const LOCKED_LISTING_STATUSES = [
  "sold",
  "reserved",
  "hidden",
  "inactive",
  "archived",
  "deleted",
  "completed"
];

const ORDER_MESSAGE_TYPES = [
  "order_sold",
  "order_confirmed",
  "meetup_order",
  "meetup_change_request",
  "meetup_change_status",
  "shipping_label_downloaded",
  "courier_pickup_scheduled",
  "parcel_dropped_off",
  "parcel_in_transit",
  "parcel_ready_for_pickup",
  "delivery_tomorrow",
  "parcel_delivered",
  "order_completed",
  "refund_requested",
  "refund_released"
];

const SWIPE_DELETE_WIDTH = 92;
const SWIPE_OPEN_THRESHOLD = 44;

function getInitialSafetyVisibility() {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(MESSAGES_SAFETY_STORAGE_KEY) !== "true";
}

function formatPrice(value) {
  const price = Number(value || 0);

  if (!price) return "Price not available";

  return `₱${price.toLocaleString("en-PH", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  })}`;
}

function formatConversationDate(dateValue) {
  if (!dateValue) return "Recently";

  const date = new Date(dateValue);
  const now = new Date();
  const diffMs = now - date;
  const diffDays = Math.floor(diffMs / 1000 / 60 / 60 / 24);
  const diffWeeks = Math.floor(diffDays / 7);

  if (diffDays < 1) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffWeeks === 1) return "1 week ago";

  return `${diffWeeks} weeks ago`;
}

function createId(prefix = "id") {
  if (window.crypto?.randomUUID) {
    return `${prefix}-${window.crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      resolve({
        id: createId("photo"),
        name: file.name,
        type: file.type,
        dataUrl: reader.result
      });
    };

    reader.onerror = () => {
      reject(new Error("Unable to read photo."));
    };

    reader.readAsDataURL(file);
  });
}

function canTrackParcel(order) {
  return [
    "dropped_off",
    "in_transit",
    "ready_for_pickup",
    "delivery_scheduled",
    "delivered",
    "completed",
    "refund_requested",
    "refunded"
  ].includes(order?.status);
}

function canSellerPrepareShipment(order) {
  return [
    "paid_waiting_seller",
    "label_downloaded",
    "courier_pickup_scheduled"
  ].includes(order?.status);
}

function getLastMessage(conversation) {
  const messages = conversation?.messages || [];
  const lastMessage = messages[messages.length - 1];

  if (!lastMessage) return conversation?.listing?.title || "Conversation";

  if (lastMessage.type === "offer") {
    const offer = lastMessage.offer;

    if (offer?.status === "accepted") {
      return `Offer accepted · ${formatPrice(offer.offerPrice)}`;
    }

    if (offer?.status === "declined") {
      return `Offer declined · ${formatPrice(offer.offerPrice)}`;
    }

    if (offer?.senderRole === "seller_counter_offer") {
      return `Seller counter-offer · ${formatPrice(offer.offerPrice)}`;
    }

    return `Offer sent · ${formatPrice(offer.offerPrice)}`;
  }

  if (lastMessage.type === "offer_status") {
    const offer = lastMessage.payload?.offer;

    if (offer?.status === "accepted") {
      return `Offer accepted · ${formatPrice(offer.offerPrice)}`;
    }

    if (offer?.status === "declined") {
      return `Offer declined · ${formatPrice(offer.offerPrice)}`;
    }

    return "Offer updated";
  }

  if (lastMessage.type === "meetup_change_request") {
    return "Meet-Up change requested";
  }

  if (lastMessage.type === "meetup_change_status") {
    return "Meet-Up updated";
  }

  if (lastMessage.orderId || lastMessage.payload?.orderId) {
    return "Order update";
  }

  if (lastMessage.text) return lastMessage.text;
  if (lastMessage.photos?.length > 0) return "Photo";

  return conversation?.listing?.title || "Conversation";
}

function getAcceptedOffer(conversation) {
  const messages = conversation?.messages || [];

  const acceptedOfferMessage = [...messages]
    .reverse()
    .find(
      (message) =>
        message.type === "offer" &&
        getOfferEffectiveStatus(message.offer) === "accepted"
    );

  return acceptedOfferMessage?.offer || null;
}

function getLatestPendingCounterOffer(conversation) {
  const messages = conversation?.messages || [];

  const counterOfferMessage = [...messages]
    .reverse()
    .find(
      (message) =>
        message.type === "offer" &&
        message.offer?.senderRole === "seller_counter_offer" &&
        getOfferEffectiveStatus(message.offer) === "pending"
    );

  return counterOfferMessage?.offer || null;
}

function getBestCheckoutOffer(conversation) {
  return getAcceptedOffer(conversation) || getLatestPendingCounterOffer(conversation);
}

function hasOrderInConversation(conversation) {
  const messages = conversation?.messages || [];

  return messages.some((message) => {
    const messageType = message.type || message.messageType || "";

    return Boolean(
      message.orderId ||
        message.payload?.orderId ||
        ORDER_MESSAGE_TYPES.includes(messageType)
    );
  });
}

function getListingStatus(conversation) {
  return String(
    conversation?.listing?.status ||
      conversation?.listingStatus ||
      conversation?.status ||
      ""
  ).toLowerCase();
}

function isListingUnavailable(conversation) {
  const status = getListingStatus(conversation);

  return LOCKED_LISTING_STATUSES.includes(status);
}

function getListingUnavailableLabel(conversation, loadingMessages = false) {
  if (loadingMessages) {
    return "Checking item status...";
  }

  if (hasOrderInConversation(conversation)) {
    return "Item already purchased";
  }

  const status = getListingStatus(conversation);

  if (status === "reserved") {
    return "Item reserved";
  }

  if (LOCKED_LISTING_STATUSES.includes(status)) {
    return "Item unavailable";
  }

  return "";
}

function isUserSeller(conversation, userId) {
  const sellerId = conversation?.sellerId || conversation?.listing?.sellerId;
  return Boolean(userId && sellerId && String(sellerId) === String(userId));
}

/* Le nom enregistré dans la conversation est celui du vendeur : si l'utilisateur
   EST le vendeur, l'interlocuteur est l'acheteur. */
function getCounterpartName(conversation, userId) {
  if (!conversation) return "Member";
  if (isUserSeller(conversation, userId)) {
    return conversation.buyerName || "Buyer";
  }
  return conversation.sellerName || "Seller";
}

function getInitial(name) {
  return String(name || "T").trim().slice(0, 1).toUpperCase() || "T";
}

function getQuickReplies({ isSeller, hasOrder, unavailable }) {
  if (unavailable) return ["Thank you!"];
  if (hasOrder) {
    return isSeller
      ? ["I will ship today", "Thanks for your order!", "Tracking coming soon"]
      : ["Thank you!", "When will you ship?", "Can you send a photo?"];
  }
  return isSeller
    ? ["Yes, it is still available", "Thanks for your interest!", "Can I send more photos?"]
    : ["Is this still available?", "Can you do a lower price?", "Can I see more photos?"];
}

function MeetupLocationBox({ label, spot, muted = false }) {
  if (!spot) return null;

  return (
    <div className={muted ? "meetup-message-location muted" : "meetup-message-location"}>
      <span>{label}</span>
      <strong>{spot.name}</strong>
      <small>{spot.address}</small>

      {spot.score && <em>Safety Score {spot.score}/100</em>}
    </div>
  );
}

function getReviewDeadline(order) {
  const baseDate =
    order?.status === "ready_for_pickup" || order?.status === "delivery_scheduled"
      ? order?.updatedAt || order?.createdAt || new Date().toISOString()
      : new Date().toISOString();

  const date = new Date(baseDate);
  date.setDate(date.getDate() + 2);

  return date.toISOString();
}

function normalizeRelayPoint(point, order = null) {
  if (!point) return null;

  if (typeof point === "string") {
    return {
      name: order?.carrier || "Pick-up point",
      address: point,
      carrier: order?.carrier || "",
      openingHours: ""
    };
  }

  const name =
    point.name ||
    point.label ||
    point.title ||
    point.branchName ||
    point.branch_name ||
    point.pointName ||
    point.point_name ||
    point.pickupPointName ||
    point.pickup_point_name ||
    point.relayPointName ||
    point.relay_point_name ||
    "";

  const address =
    point.address ||
    point.fullAddress ||
    point.full_address ||
    point.formattedAddress ||
    point.formatted_address ||
    point.streetAddress ||
    point.street_address ||
    point.pickupPointAddress ||
    point.pickup_point_address ||
    point.relayPointAddress ||
    point.relay_point_address ||
    "";

  const carrier =
    point.carrier ||
    point.provider ||
    point.network ||
    order?.carrier ||
    "";

  const openingHours =
    point.openingHours ||
    point.opening_hours ||
    point.hours ||
    point.schedule ||
    "";

  if (!name && !address) return null;

  return {
    name: name || carrier || "Pick-up point",
    address: address || "Pick-up point address unavailable.",
    carrier,
    openingHours
  };
}

function getRelayPointDetails(order) {
  const address = order?.address || {};

  const candidates = [
    address.pickupPoint,
    address.pickup_point,
    address.relayPoint,
    address.relay_point,
    address.dropOffPoint,
    address.drop_off_point,
    address.selectedPickupPoint,
    address.selected_pickup_point,
    address.selectedRelayPoint,
    address.selected_relay_point,
    order?.pickupPoint,
    order?.pickup_point,
    order?.relayPoint,
    order?.relay_point,
    order?.dropOffPoint,
    order?.drop_off_point,
    order?.selectedPickupPoint,
    order?.selected_pickup_point
  ];

  for (const candidate of candidates) {
    const normalized = normalizeRelayPoint(candidate, order);

    if (normalized?.name || normalized?.address) {
      return normalized;
    }
  }

  const fallbackName =
    address.pickupPointName ||
    address.pickup_point_name ||
    address.relayPointName ||
    address.relay_point_name ||
    address.dropOffPointName ||
    address.drop_off_point_name ||
    order?.carrier ||
    "Pick-up point";

  const fallbackAddress =
    address.pickupPointAddress ||
    address.pickup_point_address ||
    address.relayPointAddress ||
    address.relay_point_address ||
    address.dropOffPointAddress ||
    address.drop_off_point_address ||
    "";

  if (fallbackName || fallbackAddress) {
    return {
      name: fallbackName,
      address: fallbackAddress || "Pick-up point address unavailable.",
      carrier: order?.carrier || "",
      openingHours: ""
    };
  }

  return {
    name: order?.carrier || "Pick-up point",
    address: "Pick-up point address unavailable.",
    carrier: order?.carrier || "",
    openingHours: ""
  };
}

function getRelayAddress(order) {
  return getRelayPointDetails(order).address;
}

function canBuyerReviewOrder(order) {
  return ["ready_for_pickup", "delivered"].includes(order?.status);
}

function getBuyerOrderCopy(order) {
  const refundStage = getRefundStage(order);

  if (refundStage) {
    const copy = getRefundCopy(refundStage, "buyer");

    return {
      title: copy.title,
      text: copy.text,
      showTrack: true,
      showReviewActions: false
    };
  }

  if (order?.status === "completed") {
    return {
      title: "Order accepted",
      text:
        "You confirmed that everything is okay. The payment can now be released to the seller.",
      showTrack: true,
      showReviewActions: false
    };
  }

  if (order?.status === "refund_requested") {
    return {
      title: "Problem reported",
      text:
        "Your request has been submitted. The payment remains protected while TindaHan reviews the case.",
      showTrack: true,
      showReviewActions: false
    };
  }

  if (order?.status === "ready_for_pickup") {
    return {
      title: "Your parcel has arrived!",
      text:
        "Your parcel is waiting at the selected pick-up point. Please check the pick-up point details below before going there.",
      showTrack: true,
      showReviewActions: true
    };
  }

  if (order?.status === "delivered") {
    return {
      title: `Check your order before ${formatOrderDate(
        getReviewDeadline(order)
      )}`,
      text:
        "If your order matches its description, confirm that everything is okay. Report a problem if it does not match what you expected.",
      showTrack: true,
      showReviewActions: true
    };
  }

  if (order?.status === "delivery_scheduled") {
    return {
      title: "Delivery scheduled",
      text:
        "Your parcel is on its way. You will be able to confirm the order or report a problem once it has been delivered.",
      showTrack: true,
      showReviewActions: false
    };
  }

  if (order?.status === "in_transit") {
    return {
      title: "Order shipped",
      text:
        "Your parcel is currently in transit. You will be able to confirm the order once it has arrived.",
      showTrack: true,
      showReviewActions: false
    };
  }

  if (order?.status === "dropped_off") {
    return {
      title: "Order shipped",
      text:
        "The seller has dropped off the parcel. You can follow its delivery progress from the tracking page.",
      showTrack: true,
      showReviewActions: false
    };
  }

  return {
    title: "Purchase successful",
    text: `The seller must send the parcel before ${formatOrderDate(
      order?.maxShippingDate
    )}. We will keep you updated on your order.`,
    showTrack: false,
    showReviewActions: false
  };
}

function OrderAcceptanceModal({ loading, onClose, onConfirm }) {
  return (
    <div className="parcel-modal-overlay">
      <section className="parcel-bottom-sheet order-acceptance-sheet">
        <button
          type="button"
          className="parcel-sheet-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={22} />
        </button>

        <div className="order-acceptance-illustration" aria-hidden="true">
          <div className="order-acceptance-person">
            <span className="person-hair" />
            <span className="person-head" />
            <span className="person-body" />
            <span className="person-phone" />
          </div>

          <div className="order-acceptance-box">
            <span />
            <span />
          </div>
        </div>

        <h2>Confirm order acceptance</h2>

        <p>
          Your payment will be released to the seller and you will no longer be
          able to request a refund or return this order.
        </p>

        <button type="button" disabled={loading} onClick={onConfirm}>
          {loading ? "Confirming..." : "Accept order"}
        </button>

        <button type="button" className="parcel-sheet-secondary" onClick={onClose}>
          No, go back
        </button>
      </section>
    </div>
  );
}

function ReviewRatingModal({
  title,
  description,
  submitLabel,
  loading,
  onClose,
  onSubmit
}) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");

  async function handleSubmit() {
    await onSubmit({
      rating,
      comment
    });
  }

  return (
    <div className="parcel-modal-overlay">
      <section className="parcel-bottom-sheet review-rating-sheet">
        <button
          type="button"
          className="parcel-sheet-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={22} />
        </button>

        <div className="review-rating-brand-icon">
          <PackageCheck size={28} />
        </div>

        <h2>{title}</h2>
        <p>{description}</p>

        <div className="review-stars-row" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              className={
                star <= rating ? "review-star-button active" : "review-star-button"
              }
              onClick={() => setRating(star)}
              aria-label={`${star} star${star > 1 ? "s" : ""}`}
            >
              ★
            </button>
          ))}
        </div>

        <label className="review-comment-field">
          <span>Leave a review</span>

          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Share your experience with this member..."
          />
        </label>

        <button
          type="button"
          className="review-submit-button"
          disabled={loading || rating < 1}
          onClick={handleSubmit}
        >
          {loading ? "Submitting..." : submitLabel}
        </button>

        <button
          type="button"
          className="review-skip-button"
          disabled={loading}
          onClick={onClose}
        >
          Maybe later
        </button>
      </section>
    </div>
  );
}

function MessageOrderCard({
  item,
  userId,
  navigate,
  onOrderUpdated
}) {
  const [order, setOrder] = useState(null);
  const [loadingAction, setLoadingAction] = useState("");
  const [showAcceptanceModal, setShowAcceptanceModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [existingReview, setExistingReview] = useState(null);

  useEffect(() => {
    let mounted = true;

    async function loadOrder() {
      try {
        const loadedOrder = await getOrderById(item.orderId || item.payload?.orderId);

        if (mounted) {
          setOrder(loadedOrder);
        }
      } catch (error) {
        console.warn("Order message loading skipped:", error.message);
      }
    }

    loadOrder();

    return () => {
      mounted = false;
    };
  }, [item.orderId, item.payload?.orderId]);

  const isSellerOrder = Boolean(
    userId && order?.sellerId && String(userId) === String(order.sellerId)
  );

  const isBuyerOrder = Boolean(
    userId && order?.buyerId && String(userId) === String(order.buyerId)
  );

  const reviewedUserId = isSellerOrder ? order?.buyerId : order?.sellerId;
  const reviewerRole = isSellerOrder ? "seller" : "buyer";
  const reviewTargetLabel = isSellerOrder ? "buyer" : "seller";

  useEffect(() => {
    let mounted = true;

    async function loadExistingReview() {
      if (!order?.id || !userId || !reviewedUserId) {
        setExistingReview(null);
        return;
      }

      try {
        const review = await getReviewForOrder({
          orderId: order.id,
          reviewerId: userId,
          reviewedUserId
        });

        if (mounted) {
          setExistingReview(review);
        }
      } catch (error) {
        console.warn("Review loading skipped:", error.message);

        if (mounted) {
          setExistingReview(null);
        }
      }
    }

    loadExistingReview();

    return () => {
      mounted = false;
    };
  }, [order?.id, userId, reviewedUserId]);

  if (!order) {
    return (
      <div className="message-bubble">
        <p>{item.text}</p>
      </div>
    );
  }

  const isMeetupOrder = order.deliveryMethod === "meetup";

  const hasMeetupSuggestion = Boolean(
    isMeetupOrder && order.buyerSuggestedMeetupSpot
  );

  const meetupStatus = order.meetupChangeStatus || "none";
  const meetupPending = hasMeetupSuggestion && meetupStatus === "pending";
  const trackingAvailable = canTrackParcel(order);
  const buyerCopy = getBuyerOrderCopy(order);
  const relayPointDetails = getRelayPointDetails(order);
  const shouldShowRelayPointDetails =
    !isSellerOrder && order?.status === "ready_for_pickup";

  const orderCompleted = order?.status === "completed";
  const canReviewThisOrder = Boolean(
    orderCompleted &&
      userId &&
      reviewedUserId &&
      (isBuyerOrder || isSellerOrder)
  );

  async function handleMeetupDecision(nextStatus) {
    if (!order?.id || loadingAction) return;

    setLoadingAction(nextStatus);

    try {
      const updatedOrder = await updateMeetupChangeStatus(order.id, nextStatus);
      setOrder(updatedOrder);
      await onOrderUpdated?.();
    } catch (error) {
      console.error("Meet-Up status update error:", error);
      alert(error.message || "Unable to update this Meet-Up request.");
    } finally {
      setLoadingAction("");
    }
  }

  async function handleConfirmReceived() {
    if (!order?.id || loadingAction) return;

    setLoadingAction("complete");

    try {
      const updatedOrder = await completeOrder(order.id);
      setOrder(updatedOrder);
      setShowAcceptanceModal(false);
      setShowReviewModal(true);
      await onOrderUpdated?.();
    } catch (error) {
      console.error("Complete order error:", error);
      alert(error.message || "Unable to complete this order.");
    } finally {
      setLoadingAction("");
    }
  }

  async function handleSubmitReview({ rating, comment }) {
    if (!order?.id || !userId || !reviewedUserId || loadingAction) return;

    setLoadingAction("review");

    try {
      const review = await createReview({
        orderId: order.id,
        reviewerId: userId,
        reviewedUserId,
        reviewerRole,
        rating,
        comment
      });

      setExistingReview(review);
      setShowReviewModal(false);
      await onOrderUpdated?.();
    } catch (error) {
      console.error("Review submit error:", error);
      alert(error.message || "Unable to submit this review.");
    } finally {
      setLoadingAction("");
    }
  }

  if (isMeetupOrder) {
    return (
      <div className="meetup-message-card">
        <div className="meetup-message-heading">
          <Users size={22} />

          <div>
            <strong>
              {hasMeetupSuggestion
                ? "Buyer suggested another Meet-Up point"
                : "Safe Meet-Up confirmed"}
            </strong>

            {hasMeetupSuggestion && (
              <span
                className={
                  meetupStatus === "accepted"
                    ? "meetup-status accepted"
                    : meetupStatus === "declined"
                    ? "meetup-status declined"
                    : "meetup-status"
                }
              >
                {meetupStatus === "pending"
                  ? "Pending seller review"
                  : meetupStatus}
              </span>
            )}
          </div>
        </div>

        <p>{item.text}</p>

        <MeetupLocationBox
          label="Seller chosen point"
          spot={order.sellerMeetupSpot || order.meetup?.sellerSpot}
          muted={hasMeetupSuggestion}
        />

        {hasMeetupSuggestion ? (
          <MeetupLocationBox
            label="Buyer suggested point"
            spot={order.buyerSuggestedMeetupSpot}
          />
        ) : (
          <MeetupLocationBox
            label="Confirmed point"
            spot={order.meetup?.spot || order.sellerMeetupSpot}
          />
        )}

        {hasMeetupSuggestion && isSellerOrder && meetupPending && (
          <div className="meetup-message-actions">
            <button
              type="button"
              className="meetup-accept-button"
              disabled={Boolean(loadingAction)}
              onClick={() => handleMeetupDecision("accepted")}
            >
              <Check size={15} />
              {loadingAction === "accepted" ? "Accepting..." : "Accept"}
            </button>

            <button
              type="button"
              className="meetup-decline-button"
              disabled={Boolean(loadingAction)}
              onClick={() => handleMeetupDecision("declined")}
            >
              {loadingAction === "declined" ? "Declining..." : "Decline"}
            </button>
          </div>
        )}

        {hasMeetupSuggestion && !isSellerOrder && meetupPending && (
          <p>
            Your alternative location has been sent to the seller. The purchase
            continues even if the seller has not reviewed it yet.
          </p>
        )}

        {hasMeetupSuggestion && meetupStatus === "accepted" && (
          <p>The suggested Meet-Up point has been accepted by the seller.</p>
        )}

        {hasMeetupSuggestion && meetupStatus === "declined" && (
          <p>
            The seller declined the alternative location. The seller chosen point
            remains available.
          </p>
        )}
      </div>
    );
  }

  const refundStage = getRefundStage(order);
  const sellerRefundCopy =
    isSellerOrder && refundStage ? getRefundCopy(refundStage, "seller") : null;

  const orderTitle = sellerRefundCopy
    ? sellerRefundCopy.title
    : isSellerOrder
    ? "Your item has been sold"
    : buyerCopy.title;

  const orderMessage = sellerRefundCopy
    ? sellerRefundCopy.text
    : isSellerOrder
    ? trackingAvailable
      ? "The parcel has been deposited. Tracking is now available."
      : `The buyer has paid. Ship the parcel before ${formatOrderDate(
          order.maxShippingDate
        )}.`
    : buyerCopy.text;

  return (
    <>
      <div
        className={
          isSellerOrder
            ? "conversation-order-card seller-view"
            : "conversation-order-card buyer-view vinted-buyer-order-view"
        }
      >
        <div className="conversation-order-icon">
          <PackageCheck size={24} />
        </div>

        <div className="conversation-order-content">
          <strong>{orderTitle}</strong>

          <p>{orderMessage}</p>

          {shouldShowRelayPointDetails && (
            <div className="conversation-relay-point-card">
              <div className="conversation-relay-point-icon">
                <MapPin size={18} />
              </div>

              <div>
                <span>Pick-up point</span>
                <strong>{relayPointDetails.name}</strong>
                <p>{relayPointDetails.address}</p>

                {(relayPointDetails.carrier || relayPointDetails.openingHours) && (
                  <small>
                    {[relayPointDetails.carrier, relayPointDetails.openingHours]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </div>
            </div>
          )}

          <div className="conversation-order-product">
            {order.listingPhoto && (
              <img src={order.listingPhoto} alt={order.listingTitle} />
            )}

            <div>
              <span>{order.listingTitle}</span>
              <small>₱{formatTindaHanPrice(order.total)}</small>
            </div>
          </div>

          {isSellerOrder && !trackingAvailable && order.deliveryMethod !== "meetup" && (
            <div className="conversation-order-deadline">
              Ship before {formatOrderDate(order.maxShippingDate)}
            </div>
          )}

          {!isSellerOrder && !trackingAvailable && (
            <div className="conversation-order-waiting">
              Tracking will be available once the seller drops off the parcel.
            </div>
          )}

          <div className="conversation-order-actions">
            {isSellerOrder &&
              order.deliveryMethod !== "meetup" &&
              canSellerPrepareShipment(order) && (
                <button
                  type="button"
                  className="parcel-outline-button"
                  onClick={() => navigate(`/shipping-label/${order.id}`)}
                >
                  <Download size={15} />
                  Shipping label
                </button>
              )}

            {!isSellerOrder && buyerCopy.showTrack && (
              <button
                type="button"
                className="parcel-outline-button"
                onClick={() => navigate(`/tracking/${order.id}`)}
              >
                <Truck size={15} />
                {refundStage ? "Track refund" : "Track parcel"}
              </button>
            )}

            {!isSellerOrder && canBuyerReviewOrder(order) && (
              <>
                <button
                  type="button"
                  className="parcel-primary-button"
                  onClick={() => setShowAcceptanceModal(true)}
                >
                  Everything is OK
                </button>

                <button
                  type="button"
                  className="parcel-refund-button vinted-problem-button"
                  onClick={() => navigate(`/refund-request/${order.id}`)}
                >
                  I have a problem
                </button>
              </>
            )}

            {isSellerOrder && trackingAvailable && (
              <button
                type="button"
                className="parcel-primary-button"
                onClick={() => navigate(`/tracking/${order.id}`)}
              >
                <Truck size={15} />
                {refundStage ? "Track refund" : "Track parcel"}
              </button>
            )}

            {canReviewThisOrder && !existingReview && (
              <button
                type="button"
                className="order-review-cta"
                onClick={() => setShowReviewModal(true)}
              >
                ★ Rate {reviewTargetLabel}
              </button>
            )}

            {canReviewThisOrder && existingReview && (
              <div className="order-review-done">
                Review submitted · {existingReview.rating}/5
              </div>
            )}
          </div>
        </div>
      </div>

      {showAcceptanceModal && (
        <OrderAcceptanceModal
          loading={loadingAction === "complete"}
          onClose={() => setShowAcceptanceModal(false)}
          onConfirm={handleConfirmReceived}
        />
      )}

      {showReviewModal && (
        <ReviewRatingModal
          title={`Rate your ${reviewTargetLabel}`}
          description={
            isSellerOrder
              ? "Share your experience with this buyer. Your review will appear on their profile."
              : "Share your experience with this seller. Your review will appear on their profile."
          }
          submitLabel="Submit review"
          loading={loadingAction === "review"}
          onClose={() => setShowReviewModal(false)}
          onSubmit={handleSubmitReview}
        />
      )}
    </>
  );
}

export default function Messages() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const photoInputRef = useRef(null);
  const swipeStartRef = useRef({
    conversationId: "",
    startX: 0,
    startY: 0,
    isDragging: false
  });

  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState("");
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedPhotos, setSelectedPhotos] = useState([]);
  const [showBundleBox, setShowBundleBox] = useState(false);
  const [showSafety, setShowSafety] = useState(getInitialSafetyVisibility);
  const [activeTab, setActiveTab] = useState("messages");
  const [mobilePanel, setMobilePanel] = useState("inbox");
  const [errorMessage, setErrorMessage] = useState("");
  const [swipeState, setSwipeState] = useState({
    conversationId: "",
    offset: 0,
    dragging: false
  });
  const [inboxFilter, setInboxFilter] = useState("all");
  const [inboxQuery, setInboxQuery] = useState("");
  const [seenVersion, setSeenVersion] = useState(0);
  const unreadIds = useUnreadConversationIds(user?.id, seenVersion);

  useEffect(() => {
    const isChatOpen = mobilePanel === "chat";

    if (typeof document !== "undefined") {
      document.body.classList.toggle("messages-chat-open-body", isChatOpen);
    }

    return () => {
      if (typeof document !== "undefined") {
        document.body.classList.remove("messages-chat-open-body");
      }
    };
  }, [mobilePanel]);

  async function loadConversations({ keepActive = true } = {}) {
    if (!user?.id) return;

    setLoadingConversations(true);
    setErrorMessage("");

    try {
      const nextConversations = await fetchConversationsForUser(user.id);

      setConversations((current) => {
        const currentById = current.reduce((acc, conversation) => {
          acc[conversation.id] = conversation;
          return acc;
        }, {});

        return nextConversations.map((conversation) => ({
          ...conversation,
          messages: currentById[conversation.id]?.messages || []
        }));
      });

      if (!keepActive || !activeConversationId) {
        setActiveConversationId(nextConversations[0]?.id || "");
      }
    } catch (error) {
      console.error("Conversations loading error:", error);
      setErrorMessage(error.message || "Unable to load conversations.");
    } finally {
      setLoadingConversations(false);
    }
  }

  async function loadMessages(conversationId) {
    if (!conversationId || !user?.id) return;

    markConversationSeen(user.id, conversationId);
    setSeenVersion((value) => value + 1);

    setLoadingMessages(true);

    try {
      const nextMessages = await fetchMessagesForConversation(
        conversationId,
        user.id
      );

      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === conversationId
            ? {
                ...conversation,
                messages: nextMessages
              }
            : conversation
        )
      );
    } catch (error) {
      console.error("Messages loading error:", error);
      setErrorMessage(error.message || "Unable to load messages.");
    } finally {
      setLoadingMessages(false);
    }
  }

  useEffect(() => {
    if (!user?.id) return;

    loadConversations({ keepActive: false });

    const channel = subscribeToUserConversations({
      userId: user.id,
      onChange: () => loadConversations({ keepActive: true })
    });

    return () => {
      removeRealtimeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    const listingId = searchParams.get("listingId");

    if (!listingId || !user?.id) return;

    async function openConversationFromUrl() {
      try {
        const conversation = await getOrCreateConversationFromListingId({
          listingId,
          buyer: user
        });

        await loadConversations({ keepActive: true });

        setActiveConversationId(conversation.id);
        setActiveTab("messages");
        setMobilePanel("chat");
      } catch (error) {
        console.error("Open conversation error:", error);
        alert(error.message || "Unable to open conversation.");
      }
    }

    openConversationFromUrl();
  }, [searchParams, user?.id]);

  useEffect(() => {
    if (!activeConversationId || !user?.id) return;

    loadMessages(activeConversationId);

    const channel = subscribeToConversationMessages({
      conversationId: activeConversationId,
      onInsert: () => loadMessages(activeConversationId),
      onUpdate: () => loadMessages(activeConversationId)
    });

    return () => {
      removeRealtimeChannel(channel);
    };
  }, [activeConversationId, user?.id]);

  const activeConversation = useMemo(() => {
    return (
      conversations.find(
        (conversation) => conversation.id === activeConversationId
      ) ||
      conversations[0] ||
      null
    );
  }, [conversations, activeConversationId]);

  const messagesCount = conversations.length;

  const isCurrentUserSeller = useMemo(() => {
    const sellerId =
      activeConversation?.sellerId ||
      activeConversation?.listing?.sellerId ||
      activeConversation?.seller_id;

    return Boolean(user?.id && sellerId && String(user.id) === String(sellerId));
  }, [activeConversation, user?.id]);

  const acceptedOffer = useMemo(
    () => getAcceptedOffer(activeConversation),
    [activeConversation]
  );

  const checkoutOffer = useMemo(
    () => getBestCheckoutOffer(activeConversation),
    [activeConversation]
  );

  const hasOrderForActiveConversation = useMemo(() => {
    return hasOrderInConversation(activeConversation);
  }, [activeConversation]);

  const listingUnavailable = useMemo(() => {
    return isListingUnavailable(activeConversation);
  }, [activeConversation]);

  const listingUnavailableLabel = useMemo(() => {
    return getListingUnavailableLabel(activeConversation, loadingMessages);
  }, [activeConversation, loadingMessages]);

  const offerActionsLocked = useMemo(() => {
    return Boolean(
      loadingMessages ||
        hasOrderForActiveConversation ||
        listingUnavailable
    );
  }, [loadingMessages, hasOrderForActiveConversation, listingUnavailable]);

  const shouldShowListingActions = useMemo(() => {
    return Boolean(
      activeConversation?.listing?.id &&
        !loadingMessages &&
        !hasOrderForActiveConversation &&
        !listingUnavailable
    );
  }, [
    activeConversation?.listing?.id,
    loadingMessages,
    hasOrderForActiveConversation,
    listingUnavailable
  ]);

  const visibleConversations = useMemo(() => {
    const query = inboxQuery.trim().toLowerCase();

    return conversations.filter((conversation) => {
      const selling = isUserSeller(conversation, user?.id);

      if (inboxFilter === "buying" && selling) return false;
      if (inboxFilter === "selling" && !selling) return false;
      if (inboxFilter === "unread" && !unreadIds.has(String(conversation.id))) {
        return false;
      }

      if (!query) return true;

      const haystack = `${getCounterpartName(conversation, user?.id)} ${
        conversation.listing?.title || ""
      }`.toLowerCase();

      return haystack.includes(query);
    });
  }, [conversations, inboxFilter, inboxQuery, unreadIds, user?.id]);

  const inboxCounts = useMemo(() => {
    const counts = { all: conversations.length, buying: 0, selling: 0, unread: 0 };

    conversations.forEach((conversation) => {
      if (isUserSeller(conversation, user?.id)) counts.selling += 1;
      else counts.buying += 1;
      if (unreadIds.has(String(conversation.id))) counts.unread += 1;
    });

    return counts;
  }, [conversations, unreadIds, user?.id]);

  function openConversation(conversationId) {
    if (swipeState.conversationId === conversationId && swipeState.offset < 0) {
      closeSwipe();
      return;
    }

    setActiveConversationId(conversationId);
    setMobilePanel("chat");
    setActiveTab("messages");
  }

  function backToInbox() {
    setMobilePanel("inbox");
    setShowBundleBox(false);
    setSelectedPhotos([]);
  }

  function closeSwipe() {
    setSwipeState({
      conversationId: "",
      offset: 0,
      dragging: false
    });
  }

  function handleSwipeStart(conversationId, event) {
    const touch = event.touches?.[0];
    if (!touch) return;

    swipeStartRef.current = {
      conversationId,
      startX: touch.clientX,
      startY: touch.clientY,
      isDragging: true
    };

    setSwipeState((current) => ({
      conversationId,
      offset:
        current.conversationId === conversationId && current.offset < 0
          ? current.offset
          : 0,
      dragging: true
    }));
  }

  function handleSwipeMove(conversationId, event) {
    const touch = event.touches?.[0];
    const swipeStart = swipeStartRef.current;

    if (!touch || !swipeStart.isDragging || swipeStart.conversationId !== conversationId) {
      return;
    }

    const diffX = touch.clientX - swipeStart.startX;
    const diffY = touch.clientY - swipeStart.startY;

    if (Math.abs(diffY) > Math.abs(diffX) && Math.abs(diffY) > 12) {
      return;
    }

    if (Math.abs(diffX) > 8) {
      event.preventDefault();
    }

    const offset = Math.max(-SWIPE_DELETE_WIDTH, Math.min(0, diffX));

    setSwipeState({
      conversationId,
      offset,
      dragging: true
    });
  }

  function handleSwipeEnd(conversationId) {
    const shouldOpen =
      swipeState.conversationId === conversationId &&
      Math.abs(swipeState.offset) >= SWIPE_OPEN_THRESHOLD;

    swipeStartRef.current = {
      conversationId: "",
      startX: 0,
      startY: 0,
      isDragging: false
    };

    setSwipeState({
      conversationId: shouldOpen ? conversationId : "",
      offset: shouldOpen ? -SWIPE_DELETE_WIDTH : 0,
      dragging: false
    });
  }

  function getSwipeOffset(conversationId) {
    if (swipeState.conversationId !== conversationId) return 0;
    return swipeState.offset;
  }

  async function handleDeleteConversation(conversationId, event = null) {
    event?.stopPropagation?.();

    if (!conversationId || !user?.id) return;

    const confirmed = window.confirm(
      "Delete this conversation from your inbox? It will only be hidden for you."
    );

    if (!confirmed) {
      closeSwipe();
      return;
    }

    hideConversationForUser(conversationId, user.id);

    const remainingConversations = conversations.filter(
      (conversation) => String(conversation.id) !== String(conversationId)
    );

    setConversations(remainingConversations);
    closeSwipe();

    if (String(activeConversationId) === String(conversationId)) {
      setActiveConversationId(remainingConversations[0]?.id || "");
      setMobilePanel("inbox");
    }
  }

  function closeSafetyMessage() {
    setShowSafety(false);

    if (typeof window !== "undefined") {
      window.localStorage.setItem(MESSAGES_SAFETY_STORAGE_KEY, "true");
    }
  }

  async function refreshActiveConversation() {
    if (!activeConversation?.id) return;

    await loadMessages(activeConversation.id);
    await loadConversations({ keepActive: true });
  }

  function getVisibleConversationMessages(messages = []) {
    const latestOrderMessageByOrderId = new Map();

    messages.forEach((item) => {
      const orderId = item.orderId || item.payload?.orderId;

      if (orderId) {
        latestOrderMessageByOrderId.set(String(orderId), item.id);
      }
    });

    return messages.filter((item) => {
      const orderId = item.orderId || item.payload?.orderId;

      if (!orderId) return true;

      return latestOrderMessageByOrderId.get(String(orderId)) === item.id;
    });
  }

  async function handleOfferStatus(messageId, offer, nextStatus) {
    if (!activeConversation?.id || !user?.id) return;

    if (offerActionsLocked) {
      alert("This item is no longer available for offers.");
      return;
    }

    try {
      await updateOfferStatus({
        conversationId: activeConversation.id,
        messageId,
        offer,
        nextStatus,
        currentUserId: user.id
      });

      await refreshActiveConversation();
    } catch (error) {
      console.error("Offer status update error:", error);
      alert(error.message || "Unable to update this offer.");
    }
  }

  function handleBuyClick(offer = null) {
    if (offerActionsLocked) {
      alert("This item is no longer available for purchase.");
      return;
    }

    const listingId = activeConversation?.listing?.id || activeConversation?.listingId;

    if (!listingId) {
      alert("Unable to open checkout for this item.");
      return;
    }

    const selectedOffer = offer || checkoutOffer;

    if (selectedOffer?.offerPrice) {
      navigate(`/checkout/${listingId}?offerPrice=${selectedOffer.offerPrice}`);
      return;
    }

    navigate(`/checkout/${listingId}`);
  }

  function handleMakeOfferClick() {
    if (offerActionsLocked) {
      alert("This item is no longer available for offers.");
      return;
    }

    const listingId = activeConversation?.listing?.id || activeConversation?.listingId;

    if (!listingId) {
      alert("Unable to make an offer for this item.");
      return;
    }

    navigate(`/offer/${listingId}`);
  }

  function handleCounterOfferClick() {
    if (offerActionsLocked) {
      alert("This item is no longer available for counter-offers.");
      return;
    }

    const listingId = activeConversation?.listing?.id || activeConversation?.listingId;

    if (!listingId || !activeConversation?.id) {
      alert("Unable to make a counter-offer for this item.");
      return;
    }

    const params = new URLSearchParams();
    params.set("mode", "counter");
    params.set("conversationId", activeConversation.id);

    navigate(`/offer/${listingId}?${params.toString()}`);
  }

  async function handlePhotoChange(event) {
    const files = Array.from(event.target.files || []);
    const imageFiles = files.filter((file) => file.type.startsWith("image/"));

    if (imageFiles.length === 0) {
      event.target.value = "";
      return;
    }

    try {
      const photos = await Promise.all(imageFiles.map(fileToDataUrl));
      setSelectedPhotos((current) => [...current, ...photos]);
    } catch (error) {
      console.error("Photo loading error:", error);
      alert("Unable to load this photo.");
    } finally {
      event.target.value = "";
    }
  }

  function removeSelectedPhoto(photoId) {
    setSelectedPhotos((current) =>
      current.filter((photo) => photo.id !== photoId)
    );
  }

  function handleCreateBundleClick() {
    setShowBundleBox(true);
  }

  async function handleStartBundle() {
    if (!activeConversation?.id || !user?.id) return;

    try {
      await sendTextMessage({
        conversationId: activeConversation.id,
        senderId: user.id,
        text: "I would like to create a bundle with several items from your closet.",
        photos: []
      });

      setShowBundleBox(false);
      await refreshActiveConversation();
    } catch (error) {
      console.error("Bundle message error:", error);
      alert(error.message || "Unable to send bundle request.");
    }
  }

  function handlePhotoButtonClick() {
    photoInputRef.current?.click();
  }

  async function handleSendMessage() {
    const cleanMessage = message.trim();

    if (!activeConversation?.id || !user?.id) return;
    if (!cleanMessage && selectedPhotos.length === 0) return;

    try {
      await sendTextMessage({
        conversationId: activeConversation.id,
        senderId: user.id,
        text: cleanMessage,
        photos: selectedPhotos
      });

      setMessage("");
      setSelectedPhotos([]);
      await refreshActiveConversation();
    } catch (error) {
      console.error("Send message error:", error);
      alert(error.message || "Unable to send message.");
    }
  }

  async function sendQuickReply(text) {
    if (!activeConversation?.id || !user?.id) return;

    try {
      await sendTextMessage({
        conversationId: activeConversation.id,
        senderId: user.id,
        text,
        photos: []
      });

      await refreshActiveConversation();
    } catch (error) {
      console.error("Quick reply error:", error);
      alert(error.message || "Unable to send message.");
    }
  }

  function renderInboxControls() {
    const filters = [
      ["all", "All"],
      ["buying", "Buying"],
      ["selling", "Selling"],
      ["unread", "Unread"]
    ];

    return (
      <div className="tm-inbox-controls">
        <label className="tm-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={inboxQuery}
            onChange={(event) => setInboxQuery(event.target.value)}
            placeholder="Search a member or an item"
            aria-label="Search messages"
          />
        </label>

        <div className="tm-filters" role="tablist" aria-label="Filter conversations">
          {filters.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={inboxFilter === id}
              className={inboxFilter === id ? "tm-filter active" : "tm-filter"}
              onClick={() => setInboxFilter(id)}
            >
              {label}
              <span>{inboxCounts[id]}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  function renderConversationBody(conversation) {
    const selling = isUserSeller(conversation, user?.id);
    const name = getCounterpartName(conversation, user?.id);
    const unread = unreadIds.has(String(conversation.id));

    return (
      <>
        <span className="tm-thumb">
          {conversation.listing?.photo ? (
            <img src={conversation.listing.photo} alt="" />
          ) : (
            <span className="tm-thumb-empty">{getInitial(name)}</span>
          )}
          <span className="tm-thumb-badge" aria-hidden="true">
            {getInitial(name)}
          </span>
        </span>

        <span className="tm-row-main">
          <span className="tm-row-top">
            <strong>{name}</strong>
            <time>{formatConversationDate(conversation.updatedAt)}</time>
          </span>

          <span className="tm-row-item">{conversation.listing?.title}</span>

          <span className={unread ? "tm-row-last unread" : "tm-row-last"}>
            {getLastMessage(conversation)}
          </span>

          <span className="tm-row-tags">
            <span className={selling ? "tm-tag selling" : "tm-tag buying"}>
              {selling ? "Selling" : "Buying"}
            </span>
            {unread && <span className="tm-unread-dot">New</span>}
          </span>
        </span>
      </>
    );
  }

  function renderConversationList() {
    if (loadingConversations) {
      return (
        <div className="messages-mobile-empty-small">
          <p>Loading messages...</p>
          <span>Please wait a moment.</span>
        </div>
      );
    }

    if (conversations.length === 0) {
      return (
        <div className="messages-mobile-empty-small">
          <p>No conversations yet.</p>
          <span>Open an item and click “Chat with seller”.</span>
        </div>
      );
    }

    return (
      <div className="messages-mobile-list">
        {visibleConversations.length === 0 && (
          <div className="tm-empty-filter">No conversation matches your search.</div>
        )}

        {visibleConversations.map((conversation) => {
          const swipeOffset = getSwipeOffset(conversation.id);

          return (
            <div
              key={conversation.id}
              className={
                swipeOffset < 0
                  ? "messages-mobile-swipe-row tm-swipe-row is-open"
                  : "messages-mobile-swipe-row tm-swipe-row"
              }
            >
              <button
                type="button"
                className="messages-mobile-delete-action"
                onClick={(event) => handleDeleteConversation(conversation.id, event)}
              >
                Delete
              </button>

              <button
                type="button"
                className="messages-mobile-swipe-content tm-row"
                style={{
                  transform: `translateX(${swipeOffset}px)`,
                  transition: swipeState.dragging ? "none" : "transform 0.18s ease"
                }}
                onTouchStart={(event) => handleSwipeStart(conversation.id, event)}
                onTouchMove={(event) => handleSwipeMove(conversation.id, event)}
                onTouchEnd={() => handleSwipeEnd(conversation.id)}
                onTouchCancel={() => handleSwipeEnd(conversation.id)}
                onClick={() => openConversation(conversation.id)}
              >
                {renderConversationBody(conversation)}
              </button>
            </div>
          );
        })}
      </div>
    );
  }

  function renderNotificationsEmpty() {
    return (
      <section className="messages-notifications-empty">
        <div className="messages-notifications-icon">
          <Bell size={64} />
        </div>

        <h2>No notifications yet</h2>
      </section>
    );
  }

  function renderOfferCard(item) {
    const offer = item.offer;
    if (!offer) return null;

    const effectiveStatus = getOfferEffectiveStatus(offer);
    const isPending = effectiveStatus === "pending";
    const isAccepted = effectiveStatus === "accepted";
    const isDeclined = effectiveStatus === "declined";
    const isExpired = effectiveStatus === "expired";

    const isBuyerOffer = offer.senderRole === "buyer_offer";
    const isSellerCounterOffer = offer.senderRole === "seller_counter_offer";

    const shouldSellerAct =
      !offerActionsLocked && isCurrentUserSeller && isBuyerOffer && isPending;

    const shouldBuyerAct =
      !offerActionsLocked &&
      !isCurrentUserSeller &&
      ((isAccepted && !isExpired) || (isSellerCounterOffer && isPending));

    return (
      <div
        className={
          item.sender === "me"
            ? "offer-message-card own-offer"
            : "offer-message-card"
        }
      >
        <div className="offer-message-heading">
          <span>
            {isBuyerOffer
              ? isCurrentUserSeller
                ? "Buyer made an offer"
                : "You made an offer"
              : isCurrentUserSeller
              ? "You sent a counter-offer"
              : "Seller made a counter-offer"}
          </span>

          {isAccepted && <strong className="accepted">Accepted</strong>}
          {isDeclined && <strong className="declined">Declined</strong>}
          {isPending && <strong className="pending">Pending</strong>}
          {isExpired && <strong className="declined" data-testid="offer-expired">Expired</strong>}
        </div>

        <div className="offer-message-price-row">
          <strong>₱{formatRealtimePrice(offer.offerPrice)}</strong>

          {offer.itemPrice && Number(offer.itemPrice) !== Number(offer.offerPrice) && (
            <span>₱{formatRealtimePrice(offer.itemPrice)}</span>
          )}
        </div>

        {offer.protectedTotal && (
          <p className="offer-message-protected">
            ₱{formatRealtimePrice(offer.protectedTotal)} incl. Buyer Protection
          </p>
        )}

        {(isPending || isAccepted || isExpired) && (
          <p className="offer-message-protected" data-testid="offer-expiry">
            {isAccepted ? "Accepted price held. " : ""}
            {formatOfferExpiry(offer)}
          </p>
        )}

        {shouldSellerAct && (
          <div className="offer-message-actions">
            <button
              type="button"
              className="offer-accept-button"
              onClick={() => handleOfferStatus(item.id, offer, "accepted")}
            >
              <Check size={16} />
              Accept
            </button>

            <button
              type="button"
              className="offer-decline-button"
              onClick={() => handleOfferStatus(item.id, offer, "declined")}
            >
              Decline
            </button>

            <button
              type="button"
              className="offer-counter-button"
              onClick={handleCounterOfferClick}
            >
              Make counter-offer
            </button>
          </div>
        )}

        {shouldBuyerAct && (
          <div className="offer-message-actions buyer-actions">
            <button
              type="button"
              className="offer-counter-button"
              onClick={handleMakeOfferClick}
            >
              Make another offer
            </button>

            <button
              type="button"
              className="offer-accept-button"
              onClick={() => handleBuyClick(offer)}
            >
              Buy at ₱{formatRealtimePrice(offer.offerPrice)}
            </button>
          </div>
        )}

        {!offerActionsLocked && !isCurrentUserSeller && isBuyerOffer && (isPending || isExpired) && (
          <div className="offer-message-actions buyer-actions">
            <button
              type="button"
              className="offer-counter-button"
              onClick={handleMakeOfferClick}
            >
              {isExpired ? "Make a new offer" : "Change my offer"}
            </button>
          </div>
        )}
      </div>
    );
  }

  function renderOfferStatusCard(item) {
    const offer = item.payload?.offer || item.offer;

    if (!offer) {
      return (
        <div className="message-bubble">
          <p>{item.text}</p>
        </div>
      );
    }

    const isAccepted = offer.status === "accepted";
    const isOfferExpired = getOfferEffectiveStatus(offer) === "expired";
    const isBuyerOffer = offer.senderRole === "buyer_offer";
    const showBuyerBuyCta =
      !offerActionsLocked &&
      !isCurrentUserSeller &&
      isAccepted &&
      isBuyerOffer &&
      !isOfferExpired;

    const title = isAccepted
      ? isCurrentUserSeller
        ? "You accepted the buyer’s offer"
        : "The seller accepted your offer"
      : isCurrentUserSeller
      ? "You declined the buyer’s offer"
      : "The seller declined your offer";

    const description = offerActionsLocked
      ? "This item is no longer available for purchase from this conversation."
      : isAccepted && isOfferExpired
      ? "This accepted offer has expired. Make a new offer to continue."
      : isAccepted
      ? isCurrentUserSeller
        ? "The buyer can now complete the purchase from this conversation."
        : "You can now buy this item at the accepted offer price."
      : isCurrentUserSeller
      ? "The buyer has been notified."
      : "You can make another offer if you are still interested.";

    return (
      <div
        className={
          isAccepted
            ? "offer-status-message-card accepted"
            : "offer-status-message-card declined"
        }
      >
        <div className="offer-status-message-heading">
          <Check size={18} />
          <strong>{title}</strong>
        </div>

        <p>{description}</p>

        <div className="offer-status-price-row">
          <span>Offer price</span>
          <strong>₱{formatRealtimePrice(offer.offerPrice)}</strong>
        </div>

        {showBuyerBuyCta && (
          <button
            type="button"
            className="offer-status-buy-button"
            onClick={() => handleBuyClick(offer)}
          >
            Buy now
          </button>
        )}
      </div>
    );
  }

  function renderChatPanel({ mobile = false } = {}) {
    if (!activeConversation) {
      return (
        <div className="messages-empty-main">
          <h2>Select a conversation</h2>
          <p>Your messages will appear here.</p>
        </div>
      );
    }

    const counterpartName = getCounterpartName(activeConversation, user?.id);
    const quickReplies = getQuickReplies({
      isSeller: isCurrentUserSeller,
      hasOrder: hasOrderForActiveConversation,
      unavailable: listingUnavailable
    });

    return (
      <>
        <header className={mobile ? "messages-mobile-chat-header" : "messages-topbar"}>
          {mobile && (
            <button type="button" onClick={backToInbox} aria-label="Back to messages">
              <ChevronLeft size={27} />
            </button>
          )}

          <div className="tm-header-title">
            <strong>{counterpartName}</strong>
            <span>
              {activeConversation.sellerLocation} · {activeConversation.lastSeen}
            </span>
          </div>

          <button type="button" aria-label="Conversation information">
            <Info size={21} />
          </button>
        </header>

        <div className="messages-listing-summary tm-item-card">
          <Link
            to={`/item/${activeConversation.listing?.id}`}
            className="messages-listing-photo"
          >
            {activeConversation.listing?.photo ? (
              <img
                src={activeConversation.listing.photo}
                alt={activeConversation.listing.title}
              />
            ) : (
              <span>No photo</span>
            )}
          </Link>

          <div className="messages-listing-info">
            <strong>{activeConversation.listing?.title}</strong>
            <span>
              {formatPrice(activeConversation.listing?.price)}
              <em className={isCurrentUserSeller ? "tm-tag selling" : "tm-tag buying"}>
                {isCurrentUserSeller ? "Selling" : "Buying"}
              </em>
            </span>

            {listingUnavailableLabel ? (
              <small>{listingUnavailableLabel}</small>
            ) : acceptedOffer ? (
              <small>Accepted offer: {formatPrice(acceptedOffer.offerPrice)}</small>
            ) : (
              <small>Includes Buyer Protection</small>
            )}
          </div>

          {shouldShowListingActions && (
            <div className="messages-listing-actions">
              {!isCurrentUserSeller && (
                <button
                  type="button"
                  className="messages-outline-button"
                  onClick={handleMakeOfferClick}
                >
                  Make an offer
                </button>
              )}

              {!isCurrentUserSeller && (
                <button
                  type="button"
                  className="messages-buy-button"
                  onClick={() => handleBuyClick()}
                >
                  Buy
                </button>
              )}

              {isCurrentUserSeller && (
                <button
                  type="button"
                  className="messages-outline-button seller-counter-main"
                  onClick={handleCounterOfferClick}
                >
                  Make counter-offer
                </button>
              )}
            </div>
          )}
        </div>

        <div className="messages-thread">
          <div className="tm-intro">
            <span className="tm-intro-avatar">{getInitial(counterpartName)}</span>
            <span>
              <strong>{counterpartName}</strong> · {activeConversation.sellerLocation}
            </span>
          </div>

          {loadingMessages && (
            <div className="messages-mobile-empty-small">
              <p>Loading conversation...</p>
            </div>
          )}

          {getVisibleConversationMessages(activeConversation.messages || []).map((item) => (
            <div
              key={item.id}
              className={`message-bubble-row ${
                item.sender === "me" ? "me" : ""
              } ${item.type !== "text" && item.type !== "offer" ? "system" : ""}`}
            >
              {item.type === "offer" ? (
                renderOfferCard(item)
              ) : item.type === "offer_status" ? (
                renderOfferStatusCard(item)
              ) : item.orderId || item.payload?.orderId ? (
                <MessageOrderCard
                  item={item}
                  userId={user?.id}
                  navigate={navigate}
                  onOrderUpdated={refreshActiveConversation}
                />
              ) : (
                <div className="message-bubble">
                  {item.text && <p>{item.text}</p>}

                  {item.photos?.length > 0 && (
                    <div className="message-photo-grid">
                      {item.photos.map((photo) => (
                        <img
                          key={photo.id}
                          src={photo.dataUrl}
                          alt={photo.name || "Message attachment"}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {showSafety && (
          <div className="messages-safety-bar">
            <ShieldCheck size={18} />

            <p>
              For your safety, do not share personal data, external links
              or QR codes.
            </p>

            <button
              type="button"
              aria-label="Close safety message"
              onClick={closeSafetyMessage}
            >
              <X size={17} />
            </button>
          </div>
        )}

        <div className="chat-composer-wrapper">
          {!loadingMessages && !message && (
            <div className="tm-quick-replies" aria-label="Quick replies">
              {quickReplies.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="tm-quick"
                  onClick={() => sendQuickReply(text)}
                >
                  {text}
                </button>
              ))}
            </div>
          )}

          {showBundleBox && (
            <div className="chat-bundle-box">
              <div>
                <strong>Create a bundle</strong>
                <p>
                  Select several items from this seller and send them as a
                  bundle request.
                </p>
              </div>

              <button
                type="button"
                className="chat-bundle-action"
                onClick={handleStartBundle}
              >
                Start
              </button>

              <button
                type="button"
                className="chat-bundle-close"
                onClick={() => setShowBundleBox(false)}
                aria-label="Close bundle box"
              >
                <X size={17} />
              </button>
            </div>
          )}

          {selectedPhotos.length > 0 && (
            <div className="chat-photo-preview-row">
              {selectedPhotos.map((photo) => (
                <div className="chat-photo-preview" key={photo.id}>
                  <img src={photo.dataUrl} alt={photo.name || ""} />

                  <button
                    type="button"
                    onClick={() => removeSelectedPhoto(photo.id)}
                    aria-label="Remove photo"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="chat-composer">
            <button
              type="button"
              className="chat-composer-icon"
              onClick={handleCreateBundleClick}
              aria-label="Create a bundle"
            >
              <Plus size={22} />
            </button>

            <button
              type="button"
              className="chat-composer-icon"
              onClick={handlePhotoButtonClick}
              aria-label="Add photo"
            >
              <Camera size={21} />
            </button>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              className="chat-hidden-file-input"
              onChange={handlePhotoChange}
            />

            <input
              type="text"
              className="chat-message-input"
              placeholder="Send a message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleSendMessage();
                }
              }}
            />

            <button
              type="button"
              className="chat-send-button"
              onClick={handleSendMessage}
              disabled={!message.trim() && selectedPhotos.length === 0}
              aria-label="Send message"
            >
              <Send size={22} />
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <main
      className={`messages-page messages-tabbed-page ${
        showSafety ? "messages-safety-visible" : "messages-safety-hidden"
      }`}
      onClick={() => {
        if (swipeState.offset < 0) {
          closeSwipe();
        }
      }}
    >
      <section
        className={
          mobilePanel === "chat"
            ? "messages-mobile-view chat-open"
            : "messages-mobile-view"
        }
      >
        {mobilePanel === "inbox" ? (
          <>
            <header className="messages-mobile-header">
              <h1>Messages</h1>
            </header>

            <div className="messages-mobile-tabs">
              <button
                type="button"
                className={activeTab === "messages" ? "active" : ""}
                onClick={() => setActiveTab("messages")}
              >
                Messages {messagesCount}
              </button>

              <button
                type="button"
                className={activeTab === "notifications" ? "active" : ""}
                onClick={() => setActiveTab("notifications")}
              >
                Notifications
              </button>
            </div>

            {errorMessage && (
              <div className="messages-mobile-empty-small">
                <p>{errorMessage}</p>
              </div>
            )}

            {activeTab === "messages" && conversations.length > 0 && renderInboxControls()}

            {activeTab === "messages"
              ? renderConversationList()
              : renderNotificationsEmpty()}
          </>
        ) : (
          renderChatPanel({ mobile: true })
        )}
      </section>

      <div className="messages-shell messages-desktop-shell">
        <aside className="messages-sidebar">
          <div className="messages-sidebar-header">
            <h1>Messages</h1>
          </div>

          {conversations.length > 0 && renderInboxControls()}

          {conversations.length === 0 ? (
            <div className="messages-empty-sidebar">
              <p>No conversations yet.</p>
              <span>Open an item and click “Chat with seller”.</span>
            </div>
          ) : (
            <div className="messages-conversation-list">
              {visibleConversations.length === 0 && (
                <div className="tm-empty-filter">No conversation matches your search.</div>
              )}

              {visibleConversations.map((conversation) => (
                <button
                  key={conversation.id}
                  type="button"
                  className={`tm-row ${
                    conversation.id === activeConversation?.id ? "active" : ""
                  }`}
                  onClick={() => setActiveConversationId(conversation.id)}
                >
                  {renderConversationBody(conversation)}
                </button>
              ))}
            </div>
          )}
        </aside>

        <section className="messages-main">{renderChatPanel()}</section>
      </div>
    </main>
  );
}