
"use client";

import { useMemo, useState, type FormEvent } from "react";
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

/* =========================================================
   TYPES
========================================================= */

type Route = {
  id: string;
  name: string;
  district: string;
  subscriberIds: string[];
};

type Subscriber = {
  id: string;
  name: string;
  address: string;
  phone: string;
  amperage: number;
  routeId: string;
};

type Bill = {
  id: string;
  subscriberId: string;
  period: string;
  issueDate: string;
  dueDate: string;
  total: number;
  paid: number;
};

type Payment = {
  id: string;
  subscriberId: string;
  billId: string;
  amount: number;
  date: string;
  method: "Cash" | "Other";
  remainingBalance?: number;
};

type CollectorPaymentHistoryRecord = PaymentHistoryRecord & {
  subscriberId: string;
  remainingBalance?: number;
};

type PaymentMethod = "Cash" | "Other";
type VisitStatus = "VISITED" | "NOT_VISITED";
type SubscriberFilter = "all" | "not-visited" | "outstanding";

/* =========================================================
   TEMPORARY DEMO DATA

   Replace this data with backend responses later.
========================================================= */

const routes: Route[] = [
  {
    id: "RT-001",
    name: "Downtown Route",
    district: "Central District",
    subscriberIds: ["SUB-001", "SUB-002"],
  },
  {
    id: "RT-002",
    name: "North Route",
    district: "North District",
    subscriberIds: ["SUB-003", "SUB-004"],
  },
];

const subscribers: Subscriber[] = [
  {
    id: "SUB-001",
    name: "Ahmad Hassan",
    address: "Building A, Floor 2",
    phone: "03 123 456",
    amperage: 10,
    routeId: "RT-001",
  },
  {
    id: "SUB-002",
    name: "Maya Khalil",
    address: "Building A, Floor 3",
    phone: "70 234 567",
    amperage: 15,
    routeId: "RT-001",
  },
  {
    id: "SUB-003",
    name: "Omar Nasser",
    address: "Building B, Floor 1",
    phone: "71 345 678",
    amperage: 10,
    routeId: "RT-002",
  },
  {
    id: "SUB-004",
    name: "Lina Saleh",
    address: "Building C, Floor 4",
    phone: "76 456 789",
    amperage: 20,
    routeId: "RT-002",
  },
];

const initialBills: Bill[] = [
  {
    id: "BILL-2026-001",
    subscriberId: "SUB-001",
    period: "October 2026",
    issueDate: "2026-11-01",
    dueDate: "2026-11-15",
    total: 50,
    paid: 20,
  },
  {
    id: "BILL-2026-002",
    subscriberId: "SUB-001",
    period: "November 2026",
    issueDate: "2026-11-20",
    dueDate: "2026-12-05",
    total: 65,
    paid: 0,
  },
  {
    id: "BILL-2026-003",
    subscriberId: "SUB-002",
    period: "November 2026",
    issueDate: "2026-11-20",
    dueDate: "2026-12-05",
    total: 75,
    paid: 75,
  },
  {
    id: "BILL-2026-004",
    subscriberId: "SUB-003",
    period: "October 2026",
    issueDate: "2026-11-01",
    dueDate: "2026-11-15",
    total: 45,
    paid: 0,
  },
  {
    id: "BILL-2026-005",
    subscriberId: "SUB-004",
    period: "November 2026",
    issueDate: "2026-11-20",
    dueDate: "2026-12-05",
    total: 90,
    paid: 40,
  },
];

const initialPayments: Payment[] = [
  {
    id: "PAY-001",
    subscriberId: "SUB-001",
    billId: "BILL-2026-001",
    amount: 20,
    date: "2026-11-10",
    method: "Cash",
  },
  {
    id: "PAY-002",
    subscriberId: "SUB-002",
    billId: "BILL-2026-003",
    amount: 75,
    date: "2026-11-21",
    method: "Cash",
  },
  {
    id: "PAY-003",
    subscriberId: "SUB-004",
    billId: "BILL-2026-005",
    amount: 40,
    date: "2026-11-21",
    method: "Cash",
  },
];

/* =========================================================
   HELPERS
========================================================= */

function formatMoney(
  amount: string | number,
  currency = "USD"
) {
  const numericAmount = Number(amount);

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(Number.isFinite(numericAmount) ? numericAmount : 0);
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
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

function getBillBalance(bill: Bill) {
  return Math.max(bill.total - bill.paid, 0);
}

function getBillStatus(bill: Bill): BillStatus {
  const balance = getBillBalance(bill);

  if (balance === 0) return "PAID";
  if (bill.paid > 0) return "PARTIALLY_PAID";

  return "UNPAID";
}

function getSubscriberCollectionStatus(
  subscriberId: string,
  bills: Bill[]
) {
  const subscriberBills = bills.filter(
    (bill) => bill.subscriberId === subscriberId
  );

  if (subscriberBills.length === 0) {
    return "NOT_COLLECTED";
  }

  const totalBilled = subscriberBills.reduce(
    (total, bill) => total + bill.total,
    0
  );

  const totalPaid = subscriberBills.reduce(
    (total, bill) => total + bill.paid,
    0
  );

  if (totalPaid === 0) return "NOT_COLLECTED";
  if (totalPaid >= totalBilled) return "COLLECTED";

  return "PARTIALLY_COLLECTED";
}

function getSubscriberTotals(subscriberId: string, bills: Bill[]) {
  const subscriberBills = bills.filter(
    (bill) => bill.subscriberId === subscriberId
  );

  return {
    billed: subscriberBills.reduce(
      (total, bill) => total + bill.total,
      0
    ),
    collected: subscriberBills.reduce(
      (total, bill) => total + bill.paid,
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
  const [bills, setBills] = useState<Bill[]>(initialBills);
  const [payments, setPayments] = useState<Payment[]>(initialPayments);

  const [selectedRouteId, setSelectedRouteId] = useState("RT-001");
  const [selectedSubscriberId, setSelectedSubscriberId] =
    useState("SUB-001");

  const [selectedBillId, setSelectedBillId] =
    useState("BILL-2026-001");

  const [visitStatuses, setVisitStatuses] = useState<
    Record<string, VisitStatus>
  >({
    "SUB-001": "VISITED",
    "SUB-002": "NOT_VISITED",
    "SUB-003": "NOT_VISITED",
    "SUB-004": "VISITED",
  });

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SubscriberFilter>("all");

  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("Cash");
  const [notes, setNotes] = useState("");
  const isSubmitting = false;

  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<
    "success" | "error" | ""
  >("");

  const [receiptPayment, setReceiptPayment] =
    useState<CollectorPaymentHistoryRecord | null>(null);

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
      bill.subscriberId === selectedSubscriberId
  );

  const receiptBill = receiptPayment
    ? bills.find((bill) => bill.id === receiptPayment.billId)
    : undefined;

  const receiptBillDetails = receiptBill
    ? {
        billingMonth: receiptBill.period,
        totalAmount: receiptBill.total,
        currency: "USD",
      }
    : undefined;

  const routeSubscribers = subscribers.filter(
    (subscriber) => subscriber.routeId === selectedRouteId
  );

  const subscriberBills = bills.filter(
    (bill) => bill.subscriberId === selectedSubscriberId
  );

  const subscriberCollectorBills: CollectorBill[] =
    subscriberBills.map((bill) => ({
      id: bill.id,
      billingMonth: bill.period,
      subscriberName: selectedSubscriber?.name ?? "",
      routeName:
        routes.find(
          (route) => route.id === selectedSubscriber?.routeId
        )?.name ?? "",
      totalAmount: bill.total,
      paidTotal: bill.paid,
      remainingBalance: getBillBalance(bill),
      currency: "USD",
      status: getBillStatus(bill),
    }));

  const subscriberPayments: CollectorPaymentHistoryRecord[] = payments
    .filter(
      (payment) => payment.subscriberId === selectedSubscriberId
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((payment) => ({
      id: payment.id,
      subscriberId: payment.subscriberId,
      billId: payment.billId,
      amount: payment.amount,
      currency: "USD",
      paymentDate: payment.date,
      receiptNumber: payment.id,
      notes: null,
      remainingBalance: payment.remainingBalance,
    }));

  /* =========================================================
     ROUTE STATISTICS
  ========================================================= */

  const routeSubscriberIds = routeSubscribers.map(
    (subscriber) => subscriber.id
  );

  const routeBills = bills.filter((bill) =>
    routeSubscriberIds.includes(bill.subscriberId)
  );

  const routeBilled = routeBills.reduce(
    (total, bill) => total + bill.total,
    0
  );

  const routeCollected = routeBills.reduce(
    (total, bill) => total + bill.paid,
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
        .filter((bill) => bill.subscriberId === subscriber.id)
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
  }, [selectedRouteId, search, filter, bills, visitStatuses]);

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
    paymentAmount.trim() !== "" &&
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
    const nextRoute = routes.find((route) => route.id === routeId);

    if (!nextRoute) return;

    const firstSubscriber = subscribers.find(
      (subscriber) => subscriber.routeId === routeId
    );

    const nextBills = firstSubscriber
      ? bills.filter(
          (bill) => bill.subscriberId === firstSubscriber.id
        )
      : [];

    const firstCollectableBill = nextBills.find(
      (bill) => getBillBalance(bill) > 0
    );

    setSelectedRouteId(routeId);
    setSelectedSubscriberId(firstSubscriber?.id ?? "");
    setSelectedBillId(firstCollectableBill?.id ?? "");

    setSearch("");
    setFilter("all");
    setPaymentAmount("");
    clearPaymentFeedback();
  }

  function handleSubscriberChange(subscriberId: string) {
    const nextSubscriberBills = bills.filter(
      (bill) => bill.subscriberId === subscriberId
    );

    const firstCollectableBill = nextSubscriberBills.find(
      (bill) => getBillBalance(bill) > 0
    );

    setSelectedSubscriberId(subscriberId);
    setSelectedBillId(firstCollectableBill?.id ?? "");

    setPaymentAmount("");
    clearPaymentFeedback();
  }

  function handleBillChange(billId: string) {
    const bill = bills.find((item) => item.id === billId);

    if (!bill || getBillBalance(bill) <= 0) return;

    setSelectedBillId(billId);
    setPaymentAmount("");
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

  function handleRecordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedSubscriber || !selectedBill) return;

    const amount = Number(paymentAmount);
    const remainingBalance = getBillBalance(selectedBill);

    if (!Number.isFinite(amount) || amount <= 0) {
      setMessage("Enter a payment amount greater than zero.");
      setMessageType("error");
      return;
    }

    if (amount > remainingBalance) {
      setMessage(
        `Payment cannot exceed the remaining balance of ${formatMoney(
          remainingBalance
        )}.`
      );
      setMessageType("error");
      return;
    }

    const newPayment: Payment = {
      id: `PAY-${crypto.randomUUID()}`,
      subscriberId: selectedSubscriber.id,
      billId: selectedBill.id,
      amount,
      date: getTodayDate(),
      method: paymentMethod,
      remainingBalance: Math.max(remainingBalance - amount, 0),
    };

    // DEMO ONLY:
    // The real application should save this payment through the backend.
    // The backend must validate the amount and preserve payment records.

    setPayments((previous) => [newPayment, ...previous]);

    setBills((previous) =>
      previous.map((bill) =>
        bill.id === selectedBill.id
          ? { ...bill, paid: bill.paid + amount }
          : bill
      )
    );

    setPaymentAmount("");
    setMessage("Payment recorded successfully.");
    setMessageType("success");

    setReceiptPayment({
      id: newPayment.id,
      subscriberId: newPayment.subscriberId,
      billId: newPayment.billId,
      amount: newPayment.amount,
      currency: "USD",
      paymentDate: newPayment.date,
      receiptNumber: newPayment.id,
      notes: null,
      remainingBalance: newPayment.remainingBalance,
    });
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
    });
  }

  /* =========================================================
     UI
  ========================================================= */

  return (
    <div className="collector-page min-h-screen w-full overflow-x-hidden">

      {/* HEADER */}
      <header className="sticky top-0 z-20 flex min-h-[var(--header-height)] items-center justify-between border-b border-[var(--color-border)] bg-white px-4 py-3 sm:px-6 lg:px-8">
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

      <main className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:space-y-8 sm:p-6 lg:p-8">

        {/* PAGE HEADING */}
        <section>
          <h2 className="text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
            Payment Collection
          </h2>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--color-text-secondary)] sm:text-base">
            Select a route, track subscriber visits, and manage collected payments.
          </p>
        </section>

        {/* GLOBAL SUMMARY */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 sm:gap-4">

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
                    {formatMoney(totalCollected)}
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
                    {formatMoney(collectedToday)}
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
        <section className="space-y-4">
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

              const routeSubscriberCount = route.subscriberIds.length;

              const routeVisitCount = route.subscriberIds.filter(
                (id) => visitStatuses[id] === "VISITED"
              ).length;

              const routeOutstanding = bills
                .filter((bill) =>
                  route.subscriberIds.includes(bill.subscriberId)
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
                      {route.district}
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
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-teal)]">
                  Selected route
                </p>
                <h3 className="mt-1 text-xl font-bold text-[var(--color-text)]">
                  {selectedRoute.name}
                </h3>
                <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                  {selectedRoute.district}
                </p>
              </div>

              <span className="rounded-full bg-[var(--color-teal-light)] px-3 py-1.5 text-xs font-semibold text-[var(--color-teal)]">
                {routeSubscribers.length} subscribers
              </span>
            </div>

            {/* Route statistics */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">

              <Card>
                <CardContent>
                  <div className="flex items-center gap-2">
                    <UserCheck size={17} className="text-[var(--color-success)]" />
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
                    <UserX size={17} className="text-[var(--color-warning)]" />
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
                    <Wallet size={17} className="text-[var(--color-danger)]" />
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

            {/* Route collection progress */}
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
        <section className="grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-[0.9fr_1.1fr] xl:gap-6">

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
                  variant={filter === "not-visited" ? "teal" : "secondary"}
                  onClick={() => setFilter("not-visited")}
                >
                  Not visited
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant={filter === "outstanding" ? "teal" : "secondary"}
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
                        onClick={() =>
                          handleSubscriberChange(subscriber.id)
                        }
                        aria-pressed={active}
                        className={`collector-subscriber-row ${
                          active
                            ? "collector-subscriber-row--active"
                            : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar name={subscriber.name} size="md" />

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
                                    : collectionStatus === "PARTIALLY_COLLECTED"
                                      ? "PARTIALLY_PAID"
                                      : "UNPAID"
                                }
                                label={
                                  collectionStatus === "COLLECTED"
                                    ? "Collected"
                                    : collectionStatus === "PARTIALLY_COLLECTED"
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

                        <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                          {selectedSubscriber.phone}
                        </p>

                        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                          {selectedSubscriber.amperage}A subscription
                        </p>
                      </div>

                      <div className="collector-account-balance">
                        <span>Outstanding balance</span>
                        <strong>
                          {formatMoney(selectedSubscriberTotals.outstanding)}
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
                          visitStatuses[selectedSubscriber.id] === "VISITED"
                            ? "secondary"
                            : "teal"
                        }
                        fullWidth
                        className="mt-3"
                        leftIcon={
                          visitStatuses[selectedSubscriber.id] === "VISITED"
                            ? <UserX size={17} />
                            : <UserCheck size={17} />
                        }
                        onClick={() =>
                          handleVisitStatusChange(selectedSubscriber.id)
                        }
                      >
                        {visitStatuses[selectedSubscriber.id] === "VISITED"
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
                          {formatMoney(selectedSubscriberTotals.billed)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                        <p className="text-xs text-[var(--color-text-secondary)]">
                          Total Collected
                        </p>

                        <p className="mt-2 text-xl font-bold text-[var(--color-success)]">
                          {formatMoney(selectedSubscriberTotals.collected)}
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
                          billingMonth: selectedBill.period,
                          totalAmount: selectedBill.total,
                          paidTotal: selectedBill.paid,
                          currency: "USD",
                        }
                      : null
                  }
                  selectedBillBalance={selectedBillBalance}
                  paymentAmount={paymentAmount}
                  paymentMethod={paymentMethod}
                  notes={notes}
                  isSubmitting={isSubmitting}
                  paymentIsValid={paymentIsValid}
                  message={message}
                  messageType={messageType}
                  onAmountChange={(value) => {
                    setPaymentAmount(value);
                    setMessage("");
                    setMessageType("");
                    setReceiptPayment(null);
                  }}
                  onPaymentMethodChange={setPaymentMethod}
                  onNotesChange={setNotes}
                  onSubmit={handleRecordPayment}
                  formatMoney={formatMoney}
                />

                {/* PAYMENT HISTORY */}
                <PaymentHistory
                  payments={subscriberPayments}
                  formatMoney={formatMoney}
                  formatDate={formatDate}
                  onViewReceipt={handleViewReceipt}
                />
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
        subscriberName={
          subscribers.find(
            (subscriber) =>
              subscriber.id === receiptPayment?.subscriberId
          )?.name ?? ""
        }
        bill={receiptBillDetails}
        formatMoney={formatMoney}
        formatDate={formatDate}
        onClose={() => setReceiptPayment(null)}
      />
    </div>
  );
}
