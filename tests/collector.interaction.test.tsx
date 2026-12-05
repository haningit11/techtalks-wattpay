
/* @vitest-environment jsdom */

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import CollectorPage from "@/app/collector/page";

vi.mock("@/styles/collector.css", () => ({}));

const STORAGE_KEY = "wattpay:collector:pending-payment";
const RECEIPT_NUMBER = "RCP-202612-INTERACTION-001";

const sampleBill = {
  id: "interaction-bill-1",
  billingMonth: "2026-12",
  status: "UNPAID" as const,
  subscriber: {
    id: "interaction-subscriber-1",
    fullName: "Test Subscriber",
    address: "Test Address",
  },
  route: {
    id: "interaction-route-1",
    name: "Test Route",
  },
  amperageSnapshot: "5",
  previousReadingSnapshot: "1000",
  currentReadingSnapshot: "1100",
  consumptionKwh: "100",
  ratePerKwh: "0.45",
  energyCharge: "45.00",
  fixedFee: "10.00",
  totalAmount: "100.00",
  paidAmount: "0.00",
  outstandingAmount: "100.00",
  currency: "USD",
};

function apiResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

function successfulPaymentResponse(idempotencyKey: string) {
  return {
    success: true,
    data: {
      payment: {
        id: "interaction-payment-1",
        billId: sampleBill.id,
        amount: "10.00",
        currency: "USD",
        paymentDate: "2026-12-05T10:00:00.000Z",
        receiptNumber: RECEIPT_NUMBER,
        idempotencyKey,
        recordedByUserId: "collector-1",
        notes: "Interaction retry test",
        createdAt: "2026-12-05T10:00:00.000Z",
        recordedBy: {
          id: "collector-1",
          fullName: "Test Collector",
        },
        bill: {
          id: sampleBill.id,
          billingMonth: sampleBill.billingMonth,
          totalAmount: "100.00",
          currency: "USD",
          status: "PARTIALLY_PAID",
          amperageSnapshot: "5",
          previousReadingSnapshot: "1000",
          currentReadingSnapshot: "1100",
          consumptionKwh: "100",
          ratePerKwh: "0.45",
          energyCharge: "45.00",
          fixedFee: "10.00",
          subscription: {
            id: "interaction-subscription-1",
            amperage: "5",
            status: "ACTIVE",
            subscriber: {
              id: "interaction-subscriber-1",
              fullName: "Test Subscriber",
              address: "Test Address",
              routeId: "interaction-route-1",
              userId: "subscriber-user-1",
              building: {
                id: "building-1",
                name: "Test Building",
              },
              route: {
                id: "interaction-route-1",
                name: "Test Route",
              },
            },
          },
        },
      },
      receiptNumber: RECEIPT_NUMBER,
      billStatus: "PARTIALLY_PAID",
      paidTotal: "10.00",
      remainingBalance: "90.00",
    },
  };
}

describe("Collector payment interaction", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let postAttempts: Array<Record<string, unknown>>;

  beforeEach(() => {
    sessionStorage.clear();
    postAttempts = [];

    vi.spyOn(crypto, "randomUUID").mockReturnValue(
      "interaction-idempotency-key"
    );

    fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;

        const method = init?.method ?? "GET";

        if (url === "/api/bills" && method === "GET") {
          return apiResponse({
            success: true,
            data: [sampleBill],
          });
        }

        if (url === "/api/payments" && method === "GET") {
          return apiResponse({
            success: true,
            data: [],
          });
        }

        if (url === "/api/payments" && method === "POST") {
          const body = JSON.parse(String(init?.body));
          postAttempts.push(body);

          // First attempt: simulate a network failure.
          if (postAttempts.length === 1) {
            throw new TypeError("Failed to fetch");
          }

          // Retry: simulate a successful server response.
          return apiResponse(
            successfulPaymentResponse(
              String(body.idempotencyKey)
            )
          );
        }

        throw new Error(`Unexpected request: ${method} ${url}`);
      }
    );

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("retries with the same idempotency key and displays the receipt and updated balance", async () => {
    const firstRender = render(<CollectorPage />);

    // Wait for the Collector page to load its bill.
    expect(
      await screen.findAllByText("Test Subscriber")
    ).not.toHaveLength(0);

    // Enter a partial payment.
    fireEvent.change(screen.getByLabelText(/payment amount/i), {
      target: { value: "10" },
    });

    fireEvent.change(screen.getByLabelText(/notes/i), {
      target: { value: "Interaction retry test" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /record payment/i })
    );

    // The first request fails at the network layer.
    expect(
      await screen.findAllByText(
        "A network error occurred. Please retry the same payment."
      )
    ).not.toHaveLength(0);

    expect(postAttempts).toHaveLength(1);

    const originalRequest = postAttempts[0];
    const originalKey = originalRequest.idempotencyKey;

    expect(originalRequest).toMatchObject({
      billId: sampleBill.id,
      amount: "10.00",
      notes: "Interaction retry test",
      idempotencyKey: "interaction-idempotency-key",
    });

    // Verify the request was persisted.
    const savedRequest = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? "null"
    );

    expect(savedRequest).toEqual(originalRequest);

    // Simulate leaving and reloading the Collector page.
    firstRender.unmount();

    render(<CollectorPage />);

    // Verify the original payment amount is restored.
    await waitFor(() => {
      const amountInput = screen.getByLabelText(
        /payment amount/i
      ) as HTMLInputElement;

      expect(amountInput.value).toBe("10.00");
    });

    // Verify the original notes are restored.
    const notesInput = screen.getByLabelText(
      /notes/i
    ) as HTMLTextAreaElement;

    expect(notesInput.value).toBe("Interaction retry test");

    // Retry the exact same payment.
    fireEvent.click(
      screen.getByRole("button", { name: /record payment/i })
    );

    // Verify the server-confirmed receipt is displayed.
    const receipt = await screen.findByText(RECEIPT_NUMBER);
    expect(receipt).not.toBeNull();

    // Both requests must use the same idempotency key and payload.
    expect(postAttempts).toHaveLength(2);
    expect(postAttempts[1].idempotencyKey).toBe(originalKey);
    expect(postAttempts[1]).toEqual(originalRequest);

    // The server-confirmed remaining balance is displayed.
    await waitFor(() => {
      expect(
        screen.getAllByText("$90.00").length
      ).toBeGreaterThan(0);
    });

    // The saved request is cleared only after confirmed success.
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
