"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import {
  Search,
  Users,
  Wallet,
  Receipt,
  CheckCircle2,
  ArrowDownLeft,
  FileText,
  MapPin,
  UserCheck,
  UserX,
  Route as RouteIcon,
} from "lucide-react";

import "@/styles/collector.css";

import PaymentForm from "@/components/features/payments/PaymentForm";

import BillSelection, {
  type CollectorBill,
  type BillStatus,
} from "@/components/features/payments/BillSelection";

import PaymentHistory, {
  type PaymentHistoryRecord,
} from "@/components/features/payments/PaymentHistory";

import ReceiptDetails from "@/components/features/payments/ReceiptDetails";
import Avatar from "@/ui/components/data-display/Avatar";
import {
  Card,
  CardHeader,
  CardContent,
} from "@/ui/components/containers/Card";

import Button from "@/ui/components/actions/Button";
import Input from "@/ui/components/forms/Input";
import StatusBadge from "@/ui/components/feedback/StatusBadge";
import EmptyState from "@/ui/components/feedback/EmptyState";
import Alert from "@/ui/components/feedback/Alert";

import type {
  Bill as ApiBill,
  BillsListResponse,
  PaymentWithContext,
  PaymentsListResponse,
  CreatePaymentResponse,
} from "@/types/billing";

/* =========================================================
   TYPES
========================================================= */

type Route = {
  id: string;
  name: string;
  subscriberIds: string[];
};

type Subscriber = {
  id: string;
  name: string;
  address: string;
  amperage: number;
  routeId: string;
};

type Bill = ApiBill;

type Payment = {
  id: string;
  subscriberId: string;
  billId: string;
  amount: number;
  date: string;
  currency: string;
  receiptNumber: string;
  notes: string | null;
  remainingBalance?: number;
  bill: {
    billingMonth: string;
    totalAmount: number;
    currency: string;
    subscription: {
      subscriber: {
        fullName: string;
      };
    };
  };
};

type CollectorPaymentHistoryRecord = PaymentHistoryRecord & {
  subscriberId: string;
  remainingBalance?: number;
};

type CollectorReceiptPayment = CollectorPaymentHistoryRecord & {
  bill: {
    billingMonth: string;
    totalAmount: number;
    currency: string;
    subscription: {
      subscriber: {
        fullName: string;
      };
    };
  };
};

type PendingPayment = {
  billId: string;
  amount: string;
  notes: string;
  idempotencyKey: string;
};

type VisitStatus = "VISITED" | "NOT_VISITED";
type SubscriberFilter = "all" | "not-visited" | "outstanding";

/* =========================================================
   CONSTANTS
========================================================= */

const PENDING_PAYMENT_STORAGE_KEY =
  "wattpay:collector:pending-payment";

/* =========================================================
   HELPERS
========================================================= */

function toNumber(value: string | number) {
  const numericValue = Number(value);

  return Number.isFinite(numericValue) ? numericValue : 0;
}

function formatMoney(
  amount: string | number,
  currency = "USD"
) {
  const numericAmount = toNumber(amount);

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(numericAmount);
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatBillingMonth(billingMonth: string) {
  const [year, month] = billingMonth.split("-").map(Number);

  if (!year || !month) return billingMonth;

  return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

function getTodayDate() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/**
 * Use the API-provided outstandingAmount.
 * Do not recalculate an individual bill's balance in the browser.
 */
function getBillBalance(bill: Bill) {
  return Math.max(toNumber(bill.outstandingAmount), 0);
}

function getBillStatus(bill: Bill): BillStatus {
  return bill.status;
}

function isValidPendingPayment(
  value: unknown
): value is PendingPayment {
  if (!value || typeof value !== "object") {
    return false;
  }

  const pending = value as Record<string, unknown>;

  return (
    typeof pending.billId === "string" &&
    pending.billId.trim().length > 0 &&
    typeof pending.amount === "string" &&
    /^\d{1,10}\.\d{2}$/.test(pending.amount) &&
    Number(pending.amount) > 0 &&
    typeof pending.notes === "string" &&
    typeof pending.idempotencyKey === "string" &&
    pending.idempotencyKey.trim().length > 0
  );
}

function getSubscriberCollectionStatus(
  subscriberId: string,
  bills: Bill[]
) {
  const subscriberBills = bills.filter(
    (bill) => bill.subscriber.id === subscriberId
  );

  if (subscriberBills.length === 0) {
    return "NOT_COLLECTED";
  }

  const totalOutstanding = subscriberBills.reduce(
    (total, bill) => total + getBillBalance(bill),
    0
  );

  const totalBilled = subscriberBills.reduce(
    (total, bill) => total + toNumber(bill.totalAmount),
    0
  );

  const totalPaid = subscriberBills.reduce(
    (total, bill) => total + toNumber(bill.paidAmount),
    0
  );

  if (totalPaid === 0) return "NOT_COLLECTED";
  if (totalOutstanding === 0 && totalBilled > 0) return "COLLECTED";

  return "PARTIALLY_COLLECTED";
}

function getSubscriberTotals(
  subscriberId: string,
  bills: Bill[]
) {
  const subscriberBills = bills.filter(
    (bill) => bill.subscriber.id === subscriberId
  );

  return {
    billed: subscriberBills.reduce(
      (total, bill) => total + toNumber(bill.totalAmount),
      0
    ),
    collected: subscriberBills.reduce(
      (total, bill) => total + toNumber(bill.paidAmount),
      0
    ),
    outstanding: subscriberBills.reduce(
      (total, bill) => total + getBillBalance(bill),
      0
    ),
  };
}

/* =========================================================
   PAGE
========================================================= */

export default function CollectorPage() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [isPaymentsLoading, setIsPaymentsLoading] = useState(true);
  const [paymentsLoadError, setPaymentsLoadError] = useState("");

  const [requestedSelectedRouteId, setSelectedRouteId] = useState("");
  const [requestedSelectedSubscriberId, setSelectedSubscriberId] =
    useState("");
  const [requestedSelectedBillId, setSelectedBillId] = useState("");

  const [visitStatuses, setVisitStatuses] = useState<
    Record<string, VisitStatus>
  >({});

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SubscriberFilter>("all");

  const [paymentAmount, setPaymentAmount] = useState("");
  const [notes, setNotes] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recovery, setRecovery] = useState<"checking" | "clear" | "pending" | "blocked" | "confirmed">("checking");
  const hasPendingPayment = recovery !== "clear";
  const [retryPayment, setRetryPayment] = useState<PendingPayment | null>(null);

  const pendingPaymentRef = useRef<PendingPayment | null>(null);
  const hasRestoredPendingPaymentRef = useRef(false);
  const submissionInFlightRef = useRef(false);

  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<
    "success" | "error" | ""
  >("");

  const [receiptPayment, setReceiptPayment] =
    useState<CollectorReceiptPayment | null>(null);

  /* =========================================================
     LOAD COLLECTOR DATA
  ========================================================= */

  useEffect(() => {
    const controller = new AbortController();

    function restorePendingPayment(loadedBills: Bill[]) {
      if (hasRestoredPendingPaymentRef.current) {
        return;
      }

      hasRestoredPendingPaymentRef.current = true;

      let savedPayment: string | null;

      try {
        savedPayment = sessionStorage.getItem(
          PENDING_PAYMENT_STORAGE_KEY
        );
      } catch {
        setRecovery("blocked");
        setMessage(
          "Unable to access browser storage. Check your browser settings before creating a payment."
        );
        setMessageType("error");
        return;
      }

      if (savedPayment === null) {
        setRecovery("clear");
        return;
      }

      let pending: unknown;

      try {
        pending = JSON.parse(savedPayment);
      } catch {
        setMessage(
          "The saved payment attempt could not be read. Do not create another payment until the previous attempt is verified."
        );
        setMessageType("error");
        setRecovery("blocked");
        return;
      }

      if (!isValidPendingPayment(pending)) {
        setMessage(
          "The saved payment details are invalid. Do not create another payment until the previous attempt is resolved."
        );
        setMessageType("error");
        setRecovery("blocked");
        return;
      }

      // Preserve the original request and idempotency key.
      pendingPaymentRef.current = pending;
      setRetryPayment(pending);
      setRecovery("pending");

      const bill = loadedBills.find(
        (item) => item.id === pending.billId
      );

      if (!bill) {
        setMessage(
          "A previous payment attempt is saved, but its bill is not currently available. The original payment details are preserved. Do not create a new payment."
        );
        setMessageType("error");
        return;
      }

      setSelectedRouteId(bill.route.id);
      setSelectedSubscriberId(bill.subscriber.id);
      setSelectedBillId(bill.id);

      setPaymentAmount(pending.amount);
      setNotes(pending.notes);

      setMessage(
        "A previous payment attempt is pending. Retry the same payment to safely complete it."
      );
      setMessageType("error");
    }

    async function loadBills() {
      setIsLoading(true);
      setLoadError("");

      try {
        const response = await fetch("/api/bills", {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          cache: "no-store",
          signal: controller.signal,
        });

        const result = (await response.json()) as BillsListResponse;

        if (!response.ok || !result.success) {
          throw new Error(
            result.success
              ? "Unable to load bills."
              : result.error.message
          );
        }

        if (controller.signal.aborted) return;

        restorePendingPayment(result.data);
        setBills(result.data);
      } catch (error) {
        if (controller.signal.aborted) return;

        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load bills. Please try again."
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    async function loadPayments() {
      setIsPaymentsLoading(true);
      setPaymentsLoadError("");

      try {
        const response = await fetch("/api/payments", {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          cache: "no-store",
          signal: controller.signal,
        });

        const result =
          (await response.json()) as PaymentsListResponse;

        if (!response.ok || !result.success) {
          throw new Error(
            result.success
              ? "Unable to load payment history."
              : result.error.message
          );
        }

        if (controller.signal.aborted) return;

        const apiPayments: Payment[] = result.data.map(
          (payment: PaymentWithContext) => ({
            id: payment.id,
            subscriberId: payment.bill.subscription.subscriber.id,
            billId: payment.billId,
            amount: toNumber(payment.amount),
            date: payment.paymentDate.slice(0, 10),
            currency: payment.currency,
            receiptNumber: payment.receiptNumber,
            notes: payment.notes,
            bill: {
              billingMonth: payment.bill.billingMonth,
              totalAmount: toNumber(payment.bill.totalAmount),
              currency: payment.bill.currency,
              subscription: {
                subscriber: {
                  fullName:
                    payment.bill.subscription.subscriber.fullName,
                },
              },
            },
          })
        );

        setPayments(apiPayments);
      } catch (error) {
        if (controller.signal.aborted) return;

        setPayments([]);

        setPaymentsLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load payment history. Please try again."
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsPaymentsLoading(false);
        }
      }
    }

    loadBills();
    loadPayments();

    return () => {
      controller.abort();
    };
  }, []);

  /* =========================================================
     DERIVE ROUTES AND SUBSCRIBERS FROM API BILLS
  ========================================================= */

  const subscribers = useMemo<Subscriber[]>(() => {
    const subscriberMap = new Map<string, Subscriber>();

    for (const bill of bills) {
      const subscriberId = bill.subscriber.id;

      if (!subscriberMap.has(subscriberId)) {
        subscriberMap.set(subscriberId, {
          id: subscriberId,
          name: bill.subscriber.fullName,
          address: bill.subscriber.address,
          amperage: toNumber(bill.amperageSnapshot),
          routeId: bill.route.id,
        });
      }
    }

    return Array.from(subscriberMap.values());
  }, [bills]);

  const routes = useMemo<Route[]>(() => {
    const routeMap = new Map<string, Route>();

    for (const bill of bills) {
      const routeId = bill.route.id;

      if (!routeMap.has(routeId)) {
        routeMap.set(routeId, {
          id: routeId,
          name: bill.route.name,
          subscriberIds: [],
        });
      }

      const route = routeMap.get(routeId)!;

      if (!route.subscriberIds.includes(bill.subscriber.id)) {
        route.subscriberIds.push(bill.subscriber.id);
      }
    }

    return Array.from(routeMap.values());
  }, [bills]);

  /* =========================================================
     INITIAL SELECTION
  ========================================================= */

  const selectedRouteId = routes.some(
    (route) => route.id === requestedSelectedRouteId
  )
    ? requestedSelectedRouteId
    : routes[0]?.id ?? "";

  const routeSubscribers = subscribers.filter(
    (subscriber) => subscriber.routeId === selectedRouteId
  );

  const selectedSubscriberId = routeSubscribers.some(
    (subscriber) => subscriber.id === requestedSelectedSubscriberId
  )
    ? requestedSelectedSubscriberId
    : routeSubscribers[0]?.id ?? "";

  const subscriberBillsForSelection = bills.filter(
    (bill) => bill.subscriber.id === selectedSubscriberId
  );

  const selectedBillId = subscriberBillsForSelection.some(
    (bill) => bill.id === requestedSelectedBillId
  )
    ? requestedSelectedBillId
    : (
        subscriberBillsForSelection.find(
          (bill) => getBillBalance(bill) > 0
        ) ?? subscriberBillsForSelection[0]
      )?.id ?? "";

  /* =========================================================
     SELECTED DATA
  ========================================================= */

  const selectedRoute = routes.find(
    (route) => route.id === selectedRouteId
  );

  const selectedSubscriber = subscribers.find(
    (subscriber) => subscriber.id === selectedSubscriberId
  );

  const selectedBill = bills.find(
    (bill) =>
      bill.id === selectedBillId &&
      bill.subscriber.id === selectedSubscriberId
  );

  const subscriberBills = bills.filter(
    (bill) => bill.subscriber.id === selectedSubscriberId
  );

  const subscriberCollectorBills: CollectorBill[] =
    subscriberBills.map((bill) => ({
      id: bill.id,
      billingMonth: formatBillingMonth(bill.billingMonth),
      subscriberName: bill.subscriber.fullName,
      routeName: bill.route.name,
      totalAmount: bill.totalAmount,
      paidAmount: bill.paidAmount,
      outstandingAmount: bill.outstandingAmount,
      currency: bill.currency,
      status: getBillStatus(bill),
    }));

  const subscriberPayments: CollectorPaymentHistoryRecord[] =
    payments
      .filter(
        (payment) => payment.subscriberId === selectedSubscriberId
      )
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((payment) => ({
        id: payment.id,
        subscriberId: payment.subscriberId,
        billId: payment.billId,
        amount: payment.amount,
        currency: payment.currency,
        paymentDate: payment.date,
        receiptNumber: payment.receiptNumber,
        notes: payment.notes,
        remainingBalance: payment.remainingBalance,
      }));

  /* =========================================================
     ROUTE STATISTICS
  ========================================================= */

  const routeSubscriberIds = routeSubscribers.map(
    (subscriber) => subscriber.id
  );

  const routeBills = bills.filter((bill) =>
    routeSubscriberIds.includes(bill.subscriber.id)
  );

  const routeBilled = routeBills.reduce(
    (total, bill) => total + toNumber(bill.totalAmount),
    0
  );

  const routeCollected = routeBills.reduce(
    (total, bill) => total + toNumber(bill.paidAmount),
    0
  );

  const routeOutstanding = routeBills.reduce(
    (total, bill) => total + getBillBalance(bill),
    0
  );

  const visitedCount = routeSubscribers.filter(
    (subscriber) =>
      visitStatuses[subscriber.id] === "VISITED"
  ).length;

  const notVisitedCount =
    routeSubscribers.length - visitedCount;

  const collectionProgress =
    routeBilled > 0
      ? Math.min((routeCollected / routeBilled) * 100, 100)
      : 0;

  /* =========================================================
     GLOBAL STATISTICS
  ========================================================= */

  const totalOutstanding = bills.reduce(
    (total, bill) => total + getBillBalance(bill),
    0
  );

  const totalCollected = payments.reduce(
    (total, payment) => total + payment.amount,
    0
  );

  const today = getTodayDate();

  const collectedToday = payments
    .filter((payment) => payment.date === today)
    .reduce((total, payment) => total + payment.amount, 0);

  /* =========================================================
     FILTERED SUBSCRIBERS
  ========================================================= */

  const filteredSubscribers = useMemo(() => {
    return subscribers.filter((subscriber) => {
      if (subscriber.routeId !== selectedRouteId) {
        return false;
      }

      const matchesSearch = `${subscriber.name} ${subscriber.id} ${subscriber.address}`
        .toLowerCase()
        .includes(search.toLowerCase());

      const balance = bills
        .filter((bill) => bill.subscriber.id === subscriber.id)
        .reduce(
          (total, bill) => total + getBillBalance(bill),
          0
        );

      const visitStatus = visitStatuses[subscriber.id];

      const matchesFilter =
        filter === "all" ||
        (filter === "not-visited" &&
          visitStatus === "NOT_VISITED") ||
        (filter === "outstanding" && balance > 0);

      return matchesSearch && matchesFilter;
    });
  }, [
    subscribers,
    selectedRouteId,
    search,
    filter,
    bills,
    visitStatuses,
  ]);

  /* =========================================================
     SELECTED SUBSCRIBER TOTALS
  ========================================================= */

  const selectedSubscriberTotals = selectedSubscriber
    ? getSubscriberTotals(selectedSubscriber.id, bills)
    : { billed: 0, collected: 0, outstanding: 0 };

  const selectedBillBalance = selectedBill
    ? getBillBalance(selectedBill)
    : 0;

  const numericPayment = Number(paymentAmount);

  const paymentIsValid =
    recovery === "pending" && retryPayment?.billId === selectedBillId ? true :
    recovery === "clear" && paymentAmount.trim() !== "" &&
    Number.isFinite(numericPayment) &&
    numericPayment > 0 &&
    numericPayment <= selectedBillBalance;

  /* =========================================================
     EVENT HANDLERS
  ========================================================= */

  function clearPaymentFeedback() {
    setMessage("");
    setMessageType("");
    setReceiptPayment(null);
  }

  function handleRouteChange(routeId: string) {
    if (pendingPaymentRef.current || hasPendingPayment) return;

    const nextRoute = routes.find(
      (route) => route.id === routeId
    );

    if (!nextRoute) return;

    const firstSubscriber = subscribers.find(
      (subscriber) => subscriber.routeId === routeId
    );

    const nextBills = firstSubscriber
      ? bills.filter(
          (bill) => bill.subscriber.id === firstSubscriber.id
        )
      : [];

    const firstCollectableBill =
      nextBills.find((bill) => getBillBalance(bill) > 0) ??
      nextBills[0];

    setSelectedRouteId(routeId);
    setSelectedSubscriberId(firstSubscriber?.id ?? "");
    setSelectedBillId(firstCollectableBill?.id ?? "");

    setSearch("");
    setFilter("all");
    setPaymentAmount("");
    setNotes("");

    clearPaymentFeedback();
  }

  function handleSubscriberChange(event: MouseEvent<HTMLButtonElement>) {
    if (pendingPaymentRef.current || hasPendingPayment) return;
    const subscriberId = event.currentTarget.dataset.subscriberId;
    if (!subscriberId) return;

    const nextSubscriberBills = bills.filter(
      (bill) => bill.subscriber.id === subscriberId
    );

    const firstCollectableBill =
      nextSubscriberBills.find(
        (bill) => getBillBalance(bill) > 0
      ) ?? nextSubscriberBills[0];

    setSelectedSubscriberId(subscriberId);
    setSelectedBillId(firstCollectableBill?.id ?? "");

    setPaymentAmount("");
    setNotes("");

    clearPaymentFeedback();
  }

  function handleBillChange(billId: string) {
    if (pendingPaymentRef.current || hasPendingPayment) return;

    const bill = bills.find((item) => item.id === billId);

    if (!bill) return;

    setSelectedBillId(billId);
    setPaymentAmount("");
    setNotes("");

    clearPaymentFeedback();
  }

  function handleVisitStatusChange(subscriberId: string) {
    setVisitStatuses((previous) => ({
      ...previous,
      [subscriberId]:
        previous[subscriberId] === "VISITED"
          ? "NOT_VISITED"
          : "VISITED",
    }));
  }

  /* =========================================================
     RECORD PAYMENT
  ========================================================= */

  async function handleRecordPayment(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (submissionInFlightRef.current || isSubmitting || !selectedSubscriber || !selectedBill || recovery === "checking" || recovery === "blocked" || recovery === "confirmed") {
      return;
    }

    const pendingPayment = pendingPaymentRef.current;
    if (recovery === "pending" && (!pendingPayment || pendingPayment.billId !== selectedBill.id)) return;

    const amount = Number(paymentAmount);
    const remainingBalance = getBillBalance(selectedBill);

    const normalizedAmount = amount.toFixed(2);
    const normalizedNotes = notes.trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      setMessage("Enter a payment amount greater than zero.");
      setMessageType("error");
      return;
    }

    if (!pendingPayment && amount > remainingBalance) {
      setMessage(
        `Payment cannot exceed the remaining balance of ${formatMoney(
          remainingBalance,
          selectedBill.currency
        )}.`
      );
      setMessageType("error");
      return;
    }

    // Never replace an unresolved payment with a different request.
    if (
      pendingPayment &&
      (
        pendingPayment.billId !== selectedBill.id ||
        pendingPayment.amount !== normalizedAmount ||
        pendingPayment.notes !== normalizedNotes
      )
    ) {
      setMessage(
        "A previous payment attempt is still pending. Retry it using the original payment details."
      );
      setMessageType("error");
      return;
    }

    // Reuse the original key for retries.
    // Generate a new key only for a new payment.
    const idempotencyKey =
      pendingPayment?.idempotencyKey ?? crypto.randomUUID();

    const newPendingPayment: PendingPayment = pendingPayment ?? {
      billId: selectedBill.id,
      amount: normalizedAmount,
      notes: normalizedNotes,
      idempotencyKey,
    };

    submissionInFlightRef.current = true;
    // Persist before sending the request.
    try {
      sessionStorage.setItem(
        PENDING_PAYMENT_STORAGE_KEY,
        JSON.stringify(newPendingPayment)
      );
    } catch {
      submissionInFlightRef.current = false;
      if (!pendingPayment) setRecovery("blocked");
      setMessage(
        "Unable to safely save this payment attempt. Please check your browser storage and try again."
      );
      setMessageType("error");
      return;
    }

    pendingPaymentRef.current = newPendingPayment;
    setRetryPayment(newPendingPayment);
    setRecovery("pending");

    setIsSubmitting(true);
    setMessage("");
    setMessageType("");

    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          billId: newPendingPayment.billId,
          amount: newPendingPayment.amount,
          idempotencyKey: newPendingPayment.idempotencyKey,
          ...(newPendingPayment.notes
            ? { notes: newPendingPayment.notes }
            : {}),
        }),
      });

      const result =
        (await response.json()) as CreatePaymentResponse;

      if (!response.ok || !result.success) {
        setMessage(
          result.success
            ? "The payment could not be recorded. Please try again."
            : result.error.message || "Unable to record payment."
        );
        setMessageType("error");
        return;
      }

      const data = result.data;
      const recordedPayment = data.payment;

      const subscriberId =
        recordedPayment.bill.subscription.subscriber.id;

      const paymentDate =
        recordedPayment.paymentDate.slice(0, 10);

      const newRemainingBalance =
        toNumber(data.remainingBalance);

      const paymentBill = {
        billingMonth: recordedPayment.bill.billingMonth,
        totalAmount: toNumber(recordedPayment.bill.totalAmount),
        currency: recordedPayment.bill.currency,
        subscription: {
          subscriber: {
            fullName:
              recordedPayment.bill.subscription.subscriber.fullName,
          },
        },
      };

      const newPayment: Payment = {
        id: recordedPayment.id,
        subscriberId,
        billId: recordedPayment.billId,
        amount: toNumber(recordedPayment.amount),
        date: paymentDate,
        currency: recordedPayment.currency,
        receiptNumber: data.receiptNumber,
        notes: recordedPayment.notes,
        remainingBalance: newRemainingBalance,
        bill: paymentBill,
      };

      // Update the UI using the server-confirmed payment.
      setPayments((previous) => [
        newPayment,
        ...previous.filter(
          (payment) => payment.id !== newPayment.id
        ),
      ]);

      setBills((previous) =>
        previous.map((bill) =>
          bill.id === recordedPayment.billId
            ? {
                ...bill,
                paidAmount: data.paidTotal,
                outstandingAmount: data.remainingBalance,
                status: data.billStatus,
              }
            : bill
        )
      );

      setReceiptPayment({
        id: recordedPayment.id,
        subscriberId,
        billId: recordedPayment.billId,
        amount: toNumber(recordedPayment.amount),
        currency: recordedPayment.currency,
        paymentDate,
        receiptNumber: data.receiptNumber,
        notes: recordedPayment.notes,
        remainingBalance: newRemainingBalance,
        bill: {
          ...paymentBill,
          billingMonth: formatBillingMonth(
            paymentBill.billingMonth
          ),
        },
      });

      // Clear the pending request only after confirmed success.
      try {
        sessionStorage.removeItem(
          PENDING_PAYMENT_STORAGE_KEY
        );
        pendingPaymentRef.current = null;
        setRetryPayment(null);
        setRecovery("clear");
      } catch {
        setRecovery("confirmed");
        setMessage(`Payment recorded successfully. Receipt: ${data.receiptNumber}. Browser storage could not be cleared; clear the saved attempt before recording another payment.`);
        setMessageType("success");
        return;
      }

      setPaymentAmount("");
      setNotes("");

      setMessage(
        `Payment recorded successfully. Receipt: ${data.receiptNumber}`
      );
      setMessageType("success");
    } catch {
      // Preserve the original request and key for retry.
      setMessage(
        "A network error occurred. Please retry the same payment."
      );
      setMessageType("error");
    } finally {
      submissionInFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  /* =========================================================
     VIEW RECEIPT
  ========================================================= */

  function clearConfirmedPendingPayment() {
    try {
      sessionStorage.removeItem(PENDING_PAYMENT_STORAGE_KEY);
      pendingPaymentRef.current = null;
      setRetryPayment(null);
      setRecovery("clear");
      setMessage("Payment confirmed and saved attempt cleared.");
      setMessageType("success");
      setPaymentAmount("");
      setNotes("");
    } catch {
      setMessage("Payment is confirmed, but browser storage could not be cleared. Try again before recording another payment.");
      setMessageType("success");
    }
  }

  function handleViewReceipt(payment: PaymentHistoryRecord) {
    const originalPayment = payments.find(
      (item) => item.id === payment.id
    );

    if (!originalPayment) return;

    setReceiptPayment({
      ...payment,
      subscriberId: originalPayment.subscriberId,
      remainingBalance: originalPayment.remainingBalance,
      bill: {
        ...originalPayment.bill,
        billingMonth: formatBillingMonth(
          originalPayment.bill.billingMonth
        ),
      },
    });
  }

  /* =========================================================
     UI
  ========================================================= */

  return (
    <div className="collector-page min-h-screen w-full overflow-x-hidden">
      {/* HEADER */}
   <header className="collector-header sticky top-0 z-20 flex items-center justify-between border-b border-[var(--color-border)] bg-white px-4 sm:px-6 lg:px-8">
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-[var(--color-text)] sm:text-lg">
            Payment Collector Workspace
          </h1>

          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
            WattPay
          </p>
        </div>

        <div className="ml-3 flex shrink-0 items-center gap-3 sm:gap-4">
          <span className="collector-online-indicator">
            <span className="collector-online-indicator__dot" />
            Online
          </span>

          <Avatar name="Payment Collector" size="sm" />
        </div>
      </header>

     <main className="collector-main mx-auto w-full max-w-[1440px] p-4 sm:p-6 lg:p-8">
        {/* PAGE HEADING */}
          <section className="collector-page-intro">
          <h2 className="text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
            Payment Collection
          </h2>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-text-secondary)] sm:text-base">
            Select a route, track subscriber visits, and manage collected payments.
          </p>
        </section>

        {/* API LOADING / ERROR */}
        {isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-secondary)]"
          >
            Loading your assigned bills and payment history...
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--color-danger)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-danger)]"
          >
            {loadError}
          </div>
        )}

        {(recovery === "blocked" || recovery === "confirmed" || (recovery === "pending" && !bills.some((bill) => bill.id === retryPayment?.billId))) && message && (
          <div role={recovery === "confirmed" ? "status" : "alert"} className="space-y-2">
            <Alert variant={recovery === "confirmed" ? "success" : "danger"} message={message} />
            {recovery === "confirmed" && <Button type="button" onClick={clearConfirmedPendingPayment}>Clear saved attempt</Button>}
          </div>
        )}

        {!isLoading && !loadError && bills.length === 0 && (
          <div
            role="status"
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-secondary)]"
          >
            No bills are currently available for your assigned routes.
          </div>
        )}

        {/* GLOBAL SUMMARY */}
        <section className="collector-global-summary grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 sm:gap-4">
          <Card className="collector-stat-card">
            <CardContent>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Total Outstanding
                  </p>

                  <p className="mt-2 text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
                    {formatMoney(totalOutstanding)}
                  </p>

                  <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                    Remaining across all routes
                  </p>
                </div>

                <span className="collector-stat-icon collector-stat-icon--warning">
                  <Wallet size={21} />
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="collector-stat-card">
            <CardContent>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Total Collected
                  </p>

                  <p className="mt-2 text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
                    {isPaymentsLoading || paymentsLoadError
                      ? "—"
                      : formatMoney(totalCollected)}
                  </p>

                  <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                    Recorded payments
                  </p>
                </div>

                <span className="collector-stat-icon collector-stat-icon--success">
                  <ArrowDownLeft size={21} />
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="collector-stat-card sm:col-span-2 xl:col-span-1">
            <CardContent>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Collected Today
                  </p>

                  <p className="mt-2 text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
                    {isPaymentsLoading || paymentsLoadError
                      ? "—"
                      : formatMoney(collectedToday)}
                  </p>

                  <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                    Payments recorded today
                  </p>
                </div>

                <span className="collector-stat-icon collector-stat-icon--info">
                  <Receipt size={21} />
                </span>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* ROUTE SELECTION */}
          <section className="collector-route-selection space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold text-[var(--color-text)]">
                My Collection Routes
              </h3>

              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                Select a route to view its subscribers and collection progress.
              </p>
            </div>

            <span className="text-xs text-[var(--color-text-muted)]">
              {routes.length} assigned routes
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {routes.map((route) => {
              const active = selectedRouteId === route.id;

              const routeSubscriberCount =
                route.subscriberIds.length;

              const routeVisitCount = route.subscriberIds.filter(
                (id) => visitStatuses[id] === "VISITED"
              ).length;

              const routeOutstanding = bills
                .filter((bill) =>
                  route.subscriberIds.includes(bill.subscriber.id)
                )
                .reduce(
                  (total, bill) => total + getBillBalance(bill),
                  0
                );

              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => handleRouteChange(route.id)}
                  aria-pressed={active}
                  disabled={hasPendingPayment}
                  className={`collector-route-card ${
                    active ? "collector-route-card--active" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="collector-route-icon">
                      <RouteIcon size={21} />
                    </span>

                    {active && (
                      <span className="collector-route-selected">
                        <CheckCircle2 size={15} />
                        Selected
                      </span>
                    )}
                  </div>

                  <div className="mt-4 text-left">
                    <p className="font-semibold text-[var(--color-text)]">
                      {route.name}
                    </p>

                    <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)]">
                      <MapPin size={13} />
                      Subscribers with available bills
                    </p>
                  </div>

                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div className="text-left">
                      <p className="text-xs text-[var(--color-text-secondary)]">
                        Subscribers
                      </p>

                      <p className="mt-1 text-lg font-bold text-[var(--color-text)]">
                        {routeSubscriberCount}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-xs text-[var(--color-text-secondary)]">
                        Visited
                      </p>

                      <p className="mt-1 text-lg font-bold text-[var(--color-teal)]">
                        {routeVisitCount}/{routeSubscriberCount}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-xs text-[var(--color-text-secondary)]">
                        Outstanding
                      </p>

                      <p className="mt-1 text-sm font-bold text-[var(--color-warning)]">
                        {formatMoney(routeOutstanding)}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* SELECTED ROUTE OVERVIEW */}
        {selectedRoute && (
          <section className="collector-route-overview space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-teal)]">
                  Selected route
                </p>

                <h3 className="mt-1 text-xl font-bold text-[var(--color-text)]">
                  {selectedRoute.name}
                </h3>

                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                  Subscribers with available bills
                </p>
              </div>

              <span className="rounded-full bg-[var(--color-teal-light)] px-3 py-1.5 text-xs font-semibold text-[var(--color-teal)]">
                {routeSubscribers.length} subscribers
              </span>
            </div>

            {/* ROUTE STATISTICS */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Card>
                <CardContent>
                  <div className="flex items-center gap-2">
                    <UserCheck
                      size={17}
                      className="text-[var(--color-success)]"
                    />

                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Visited
                    </p>
                  </div>

                  <p className="mt-3 text-2xl font-bold text-[var(--color-success)]">
                    {visitedCount}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent>
                  <div className="flex items-center gap-2">
                    <UserX
                      size={17}
                      className="text-[var(--color-warning)]"
                    />

                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Not visited
                    </p>
                  </div>

                  <p className="mt-3 text-2xl font-bold text-[var(--color-warning)]">
                    {notVisitedCount}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent>
                  <div className="flex items-center gap-2">
                    <Wallet
                      size={17}
                      className="text-[var(--color-danger)]"
                    />

                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Outstanding
                    </p>
                  </div>

                  <p className="mt-3 text-2xl font-bold text-[var(--color-text)]">
                    {formatMoney(routeOutstanding)}
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* ROUTE COLLECTION PROGRESS */}
            <Card>
              <CardContent>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-[var(--color-text)]">
                      Route Collection Progress
                    </p>

                    <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                      Collected amount compared with total billed amount
                    </p>
                  </div>

                  <span className="text-xl font-bold text-[var(--color-teal)]">
                    {collectionProgress.toFixed(1)}%
                  </span>
                </div>

                <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-[var(--color-surface-secondary)]">
                  <div
                    className="h-full rounded-full bg-[var(--color-teal)] transition-all duration-300"
                    style={{ width: `${collectionProgress}%` }}
                  />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Total billed
                    </p>

                    <p className="mt-1 font-semibold text-[var(--color-text)]">
                      {formatMoney(routeBilled)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Collected
                    </p>

                    <p className="mt-1 font-semibold text-[var(--color-success)]">
                      {formatMoney(routeCollected)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      Remaining
                    </p>

                    <p className="mt-1 font-semibold text-[var(--color-warning)]">
                      {formatMoney(routeOutstanding)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </section>
        )}

        {/* MAIN WORKSPACE */}
        <section className="collector-workspace grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)] xl:gap-6">
          {/* SUBSCRIBERS IN SELECTED ROUTE */}
          <Card className="min-w-0 overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Users
                  size={20}
                  className="shrink-0 text-[var(--color-primary)]"
                />

                <h3 className="font-semibold text-[var(--color-text)]">
                  Route Subscribers
                </h3>

                <span className="ml-auto text-xs text-[var(--color-text-muted)]">
                  {filteredSubscribers.length} shown
                </span>
              </div>

              <div className="mt-4">
                <Input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search this route..."
                  aria-label="Search subscribers in selected route"
                  leftIcon={<Search size={17} />}
                  containerClassName="collector-search"
                />
              </div>

              <div className="collector-filter-row mt-3">
                <Button
                  type="button"
                  size="sm"
                  variant={filter === "all" ? "teal" : "secondary"}
                  onClick={() => setFilter("all")}
                >
                  All
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant={
                    filter === "not-visited" ? "teal" : "secondary"
                  }
                  onClick={() => setFilter("not-visited")}
                >
                  Not visited
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant={
                    filter === "outstanding" ? "teal" : "secondary"
                  }
                  onClick={() => setFilter("outstanding")}
                >
                  Outstanding
                </Button>
              </div>
            </CardHeader>

            <CardContent>
              <div className="divide-y divide-[var(--color-border)]">
                {filteredSubscribers.length > 0 ? (
                  filteredSubscribers.map((subscriber) => {
                    const active =
                      selectedSubscriberId === subscriber.id;

                    const totals = getSubscriberTotals(
                      subscriber.id,
                      bills
                    );

                    const visitStatus =
                      visitStatuses[subscriber.id] ?? "NOT_VISITED";

                    const collectionStatus =
                      getSubscriberCollectionStatus(
                        subscriber.id,
                        bills
                      );

                    return (
                      <button
                        key={subscriber.id}
                        type="button"
                        data-subscriber-id={subscriber.id}
                        onClick={handleSubscriberChange}
                        aria-pressed={active}
                        disabled={hasPendingPayment}
                        className={`collector-subscriber-row ${
                          active
                            ? "collector-subscriber-row--active"
                            : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar
                            name={subscriber.name}
                            size="md"
                          />

                          <div className="min-w-0 text-left">
                            <p className="truncate text-sm font-semibold text-[var(--color-text)]">
                              {subscriber.name}
                            </p>

                            <p className="mt-1 truncate text-xs text-[var(--color-text-secondary)]">
                              {subscriber.id} · {subscriber.address}
                            </p>

                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <StatusBadge
                                status={
                                  visitStatus === "VISITED"
                                    ? "ACTIVE"
                                    : "PENDING"
                                }
                                label={
                                  visitStatus === "VISITED"
                                    ? "Visited"
                                    : "Not visited"
                                }
                              />

                              <StatusBadge
                                status={
                                  collectionStatus === "COLLECTED"
                                    ? "PAID"
                                    : collectionStatus ===
                                        "PARTIALLY_COLLECTED"
                                      ? "PARTIALLY_PAID"
                                      : "UNPAID"
                                }
                                label={
                                  collectionStatus === "COLLECTED"
                                    ? "Collected"
                                    : collectionStatus ===
                                        "PARTIALLY_COLLECTED"
                                      ? "Partially collected"
                                      : "Not collected"
                                }
                              />
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold text-[var(--color-text)]">
                            {formatMoney(totals.outstanding)}
                          </p>

                          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                            Outstanding
                          </p>
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <EmptyState
                    title="No subscribers found"
                    description="Try another search or filter in this route."
                    icon={<Users size={25} />}
                    className="py-8"
                  />
                )}
              </div>
            </CardContent>
          </Card>

          {/* SUBSCRIBER DETAILS */}
          <div className="min-w-0 space-y-5">
            {selectedSubscriber ? (
              <>
                {/* SUBSCRIBER ACCOUNT */}
                <Card className="overflow-hidden">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <FileText
                        size={20}
                        className="text-[var(--color-primary)]"
                      />

                      <h3 className="font-semibold text-[var(--color-text)]">
                        Subscriber Account
                      </h3>
                    </div>
                  </CardHeader>

                  <CardContent>
                    <div className="flex flex-wrap items-center gap-3">
                      <Avatar
                        name={selectedSubscriber.name}
                        size="lg"
                      />

                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-[var(--color-text)]">
                          {selectedSubscriber.name}
                        </p>

                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                          {selectedSubscriber.id} · {selectedSubscriber.address}
                        </p>

                        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                          {selectedSubscriber.amperage}A subscription
                        </p>
                      </div>

                      <div className="collector-account-balance">
                        <span>Outstanding balance</span>

                        <strong>
                          {formatMoney(
                            selectedSubscriberTotals.outstanding
                          )}
                        </strong>
                      </div>
                    </div>

                    {/* VISIT STATUS */}
                    <div className="mt-5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-secondary)] p-4">
                      <div>
                        <p className="text-sm font-semibold text-[var(--color-text)]">
                          Subscriber Visit Status
                        </p>

                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                          Track whether this subscriber has been visited.
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="md"
                        variant={
                          visitStatuses[selectedSubscriber.id] ===
                          "VISITED"
                            ? "secondary"
                            : "teal"
                        }
                        fullWidth
                        className="mt-3"
                        leftIcon={
                          visitStatuses[selectedSubscriber.id] ===
                          "VISITED" ? (
                            <UserX size={17} />
                          ) : (
                            <UserCheck size={17} />
                          )
                        }
                        onClick={() =>
                          handleVisitStatusChange(
                            selectedSubscriber.id
                          )
                        }
                      >
                        {visitStatuses[selectedSubscriber.id] ===
                        "VISITED"
                          ? "Mark as not visited"
                          : "Mark as visited"}
                      </Button>
                    </div>

                    {/* SUBSCRIBER FINANCIAL SUMMARY */}
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          Total Billed
                        </p>

                        <p className="mt-2 text-xl font-bold text-[var(--color-text)]">
                          {formatMoney(
                            selectedSubscriberTotals.billed
                          )}
                        </p>
                      </div>

                      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          Total Collected
                        </p>

                        <p className="mt-2 text-xl font-bold text-[var(--color-success)]">
                          {formatMoney(
                            selectedSubscriberTotals.collected
                          )}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* SUBSCRIBER BILLS */}
                <Card className="overflow-hidden">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Receipt
                          size={20}
                          className="text-[var(--color-primary)]"
                        />

                        <h3 className="font-semibold text-[var(--color-text)]">
                          Subscriber Bills
                        </h3>
                      </div>

                      <span className="text-xs text-[var(--color-text-muted)]">
                        {subscriberBills.length} bills
                      </span>
                    </div>
                  </CardHeader>

                  <CardContent>
                    <BillSelection
                      bills={subscriberCollectorBills}
                      selectedBillId={selectedBillId}
                      onSelect={handleBillChange}
                      formatMoney={formatMoney}
                    />
                  </CardContent>
                </Card>

                {/* RECORD PAYMENT */}
                <PaymentForm
                  selectedBill={
                    selectedBill
                      ? {
                          id: selectedBill.id,
                          billingMonth: selectedBill.billingMonth,
                          totalAmount: selectedBill.totalAmount,
                          paidAmount: selectedBill.paidAmount,
                          currency: selectedBill.currency,
                        }
                      : null
                  }
                  selectedBillBalance={selectedBillBalance}
                  paymentAmount={paymentAmount}
                  notes={notes}
                  isSubmitting={isSubmitting}
                  retrying={recovery === "pending" && retryPayment?.billId === selectedBillId}
                  paymentIsValid={paymentIsValid}
                  message={message}
                  messageType={messageType}
                  receiptNumber={receiptPayment?.receiptNumber}
                  onAmountChange={(value) => {
                    if (pendingPaymentRef.current) return;

                    setPaymentAmount(value);
                    setMessage("");
                    setMessageType("");
                    setReceiptPayment(null);
                  }}
                  onNotesChange={(value) => {
                    if (pendingPaymentRef.current) return;

                    setNotes(value);
                  }}
                  onSubmit={handleRecordPayment}
                  formatMoney={formatMoney}
                />

                {/* PAYMENT HISTORY */}
                {isPaymentsLoading ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-secondary)]"
                  >
                    Loading payment history...
                  </div>
                ) : paymentsLoadError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-[var(--color-danger)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-danger)]"
                  >
                    Unable to load payment history:{" "}
                    {paymentsLoadError}
                  </div>
                ) : (
                  <PaymentHistory
                    payments={subscriberPayments}
                    formatMoney={formatMoney}
                    formatDate={formatDate}
                    onViewReceipt={handleViewReceipt}
                  />
                )}
              </>
            ) : (
              <Card>
                <CardContent>
                  <EmptyState
                    title="No subscriber selected"
                    description="Select a subscriber from this route to view their account."
                    icon={<Users size={25} />}
                    className="py-10"
                  />
                </CardContent>
              </Card>
            )}
          </div>
        </section>
      </main>

      {/* RECEIPT DETAILS */}
      <ReceiptDetails
        payment={receiptPayment}
        formatMoney={formatMoney}
        formatDate={formatDate}
        onClose={() => setReceiptPayment(null)}
      />
    </div>
  );
}
