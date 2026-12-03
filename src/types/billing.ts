
export type BillStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID";

export type ApiError = {
  code: string;
  message: string;
};

export type ApiResponse<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: ApiError;
    };

// GET /api/bills and GET /api/bills/[id]

export type Bill = {
  id: string;
  billingMonth: string;
  status: BillStatus;

  subscriber: {
    id: string;
    fullName: string;
    address: string;
  };

  route: {
    id: string;
    name: string;
  };

  amperageSnapshot: string;
  previousReadingSnapshot: string;
  currentReadingSnapshot: string;
  consumptionKwh: string;
  ratePerKwh: string;
  energyCharge: string;
  fixedFee: string;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  currency: string;
};

export type BillsListResponse = ApiResponse<Bill[]>;
export type BillDetailsResponse = ApiResponse<Bill>;

// GET /api/payments, GET /api/payments/[id]
// POST /api/payments

export type PaymentWithContext = {
  id: string;
  billId: string;
  amount: string;
  currency: string;
  paymentDate: string;
  receiptNumber: string;
  idempotencyKey: string;
  recordedByUserId: string;
  notes: string | null;
  createdAt: string;

  recordedBy: {
    id: string;
    fullName: string;
  };

  bill: {
    id: string;
    billingMonth: string;
    totalAmount: string;
    currency: string;
    status: BillStatus;
    amperageSnapshot: string;
    previousReadingSnapshot: string;
    currentReadingSnapshot: string;
    consumptionKwh: string;
    ratePerKwh: string;
    energyCharge: string;
    fixedFee: string;

    subscription: {
      id: string;
      amperage: string;
      status: string;

      subscriber: {
        id: string;
        fullName: string;
        address: string;
        routeId: string;
        userId: string;

        building: {
          id: string;
          name: string;
        };

        route: {
          id: string;
          name: string;
        };
      };
    };
  };
};

export type PaymentsListResponse = ApiResponse<PaymentWithContext[]>;
export type PaymentDetailsResponse = ApiResponse<PaymentWithContext>;

export type CreatePaymentRequest = {
  billId: string;
  amount: string;
  idempotencyKey: string;
  notes?: string | null;
  currency?: string;
};

export type CreatePaymentResponse = ApiResponse<{
  payment: PaymentWithContext;
  receiptNumber: string;
  billStatus: BillStatus;
  paidTotal: string;
  remainingBalance: string;
}>;
