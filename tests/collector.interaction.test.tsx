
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
import { CollectorIdentityProvider } from "@/components/features/payments/CollectorIdentity";

vi.mock("@/styles/collector.css", () => ({}));
vi.mock("@/server/auth/actions", () => ({ logoutAction: vi.fn() }));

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
        notes: "Interaction retry test" as string | null,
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

  it("shows the collector identity and logout in the workspace header", () => {
    render(<CollectorIdentityProvider name="Nadia Haddad"><CollectorPage /></CollectorIdentityProvider>);
    expect(screen.getByText("Signed in as Nadia Haddad")).not.toBeNull();
    expect(screen.getByLabelText("Nadia Haddad")).not.toBeNull();
    expect(screen.getByText("Online")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Log out" })).not.toBeNull();
  });

  it("keeps full subscriber IDs searchable and accessible", async () => {
    render(<CollectorPage />);
    const row = await screen.findByRole("button", { name: /Subscriber ID: interaction-subscriber-1/i });
    expect(row.textContent).toContain("Test Address");
    fireEvent.change(screen.getByLabelText("Search subscribers in selected route"), { target: { value: sampleBill.subscriber.id } });
    expect(screen.getByRole("button", { name: /Subscriber ID: interaction-subscriber-1/i })).not.toBeNull();
  });

  it("synchronizes the selection and clears payment drafts when search changes", async () => {
    const other = { ...sampleBill, id: "bill-2", subscriber: { ...sampleBill.subscriber, id: "subscriber-2", fullName: "Second Subscriber", address: "Other Address" } };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/bills") return apiResponse({ success: true, data: [sampleBill, other] });
      if (String(input) === "/api/payments") return apiResponse({ success: true, data: [] });
      throw new Error("Unexpected request");
    });
    render(<CollectorPage />);
    await screen.findByText("2 shown");
    fireEvent.change(screen.getByLabelText(/payment amount/i), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/notes/i), { target: { value: "private draft" } });
    const searchInput = screen.getByLabelText("Search subscribers in selected route");
    fireEvent.change(searchInput, { target: { value: "Second Subscriber" } });
    expect(screen.getByText("1 shown")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Subscriber ID: subscriber-2/i }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText(/payment amount/i) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/notes/i) as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(searchInput, { target: { value: "no match" } });
    expect(screen.getByText("0 shown")).not.toBeNull();
    expect(screen.getByText("No subscriber selected")).not.toBeNull();
    expect(screen.queryByText("Subscriber Account")).toBeNull();
    fireEvent.change(searchInput, { target: { value: "Second Subscriber" } });
    expect(screen.getByText("1 shown")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Subscriber ID: subscriber-2/i }).getAttribute("aria-pressed")).toBe("true");
  });

  it("combines search with positive outstanding balances and excludes paid bills", async () => {
    const partial = { ...sampleBill, id: "partial-bill", status: "PARTIALLY_PAID", paidAmount: "40.00", outstandingAmount: "60.00", subscriber: { ...sampleBill.subscriber, id: "partial-id", fullName: "Partial Person", address: "Cedar Street" } };
    const paid = { ...sampleBill, id: "paid-bill", status: "PAID", paidAmount: "100.00", outstandingAmount: "0.00", subscriber: { ...sampleBill.subscriber, id: "paid-id", fullName: "Paid Person", address: "Olive Street" } };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/bills") return apiResponse({ success: true, data: [sampleBill, partial, paid] });
      if (String(input) === "/api/payments") return apiResponse({ success: true, data: [] });
      throw new Error("Unexpected request");
    });
    render(<CollectorPage />);
    await screen.findByText("3 shown");
    fireEvent.click(screen.getByRole("button", { name: "Outstanding" }));
    expect(screen.getByText("2 shown")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Subscriber ID: partial-id/i })).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Subscriber ID: paid-id/i })).toBeNull();
    const searchInput = screen.getByLabelText("Search subscribers in selected route");
    for (const query of ["partial person", "partial-id", "cedar street"]) {
      fireEvent.change(searchInput, { target: { value: query } });
      expect(screen.getByText("1 shown")).not.toBeNull();
      expect(screen.getByRole("button", { name: /Subscriber ID: partial-id/i }).getAttribute("aria-pressed")).toBe("true");
    }
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getByRole("button", { name: /Subscriber ID: partial-id/i }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(searchInput, { target: { value: "olive" } });
    expect(screen.getByText("0 shown")).not.toBeNull();
    expect(screen.queryByText("Subscriber Account")).toBeNull();
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getByText("2 shown")).not.toBeNull();
  });

  it("keeps a pending payment visible and locks filtering until the original retry", async () => {
    render(<CollectorPage />);
    await screen.findAllByText("Test Subscriber");
    fireEvent.click(screen.getByRole("button", { name: "Outstanding" }));
    const searchInput = screen.getByLabelText("Search subscribers in selected route") as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "Test" } });
    fireEvent.change(screen.getByLabelText(/payment amount/i), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/notes/i), { target: { value: "Interaction retry test" } });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findAllByText(/network error occurred/i);
    expect(searchInput.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Outstanding" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(searchInput, { target: { value: "no match" } });
    fireEvent.click(screen.getByRole("button", { name: "Outstanding" }));
    expect(screen.getByText("1 shown")).not.toBeNull();
    expect((screen.getByLabelText(/payment amount/i) as HTMLInputElement).value).toBe("10");
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY)!)).toMatchObject({ billId: sampleBill.id, amount: "10.00", idempotencyKey: "interaction-idempotency-key" });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findByText(RECEIPT_NUMBER);
    expect(postAttempts[1]).toEqual(postAttempts[0]);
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

  it("replays the original payment after a lost response and a reload with a paid bill", async () => {
    let recorded = 0;
    let original: Record<string, unknown> | undefined;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/bills") return apiResponse({ success: true, data: [{ ...sampleBill, status: recorded ? "PAID" : "UNPAID", paidAmount: recorded ? "100.00" : "0.00", outstandingAmount: recorded ? "0.00" : "100.00" }] });
      if (url === "/api/payments" && init?.method === "GET") return apiResponse({ success: true, data: [] });
      if (url === "/api/payments" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        postAttempts.push(body);
        if (!original) { original = body; recorded++; throw new TypeError("Response lost"); }
        expect(body).toEqual(original);
        const result = successfulPaymentResponse(String(body.idempotencyKey));
        result.data.payment.amount = "100.00";
        result.data.payment.notes = null;
        result.data.billStatus = "PAID";
        result.data.paidTotal = "100.00";
        result.data.remainingBalance = "0.00";
        return apiResponse(result);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    const first = render(<CollectorPage />);
    await screen.findAllByText("Test Subscriber");
    fireEvent.change(screen.getByLabelText(/payment amount/i), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findAllByText(/network error occurred/i);
    first.unmount();
    render(<CollectorPage />);
    await waitFor(() => expect((screen.getByLabelText(/payment amount/i) as HTMLInputElement).value).toBe("100.00"));
    expect((screen.getByLabelText(/payment amount/i) as HTMLInputElement).checkValidity()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findByText(RECEIPT_NUMBER);
    expect(postAttempts).toHaveLength(2);
    expect(postAttempts[1]).toEqual(postAttempts[0]);
    expect(recorded).toBe(1);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it.each(["{broken", "", JSON.stringify({ billId: "invalid" })])("blocks submissions for corrupt saved data %s", async (saved) => {
    sessionStorage.setItem(STORAGE_KEY, saved);
    render(<CollectorPage />);
    await screen.findAllByText(/saved payment (attempt|details)/i);
    const form = screen.getByLabelText(/payment amount/i).closest("form")!;
    fireEvent.change(screen.getByLabelText(/payment amount/i), { target: { value: "10" } });
    fireEvent.submit(form);
    expect(postAttempts).toHaveLength(0);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(saved);
    expect(crypto.randomUUID).not.toHaveBeenCalled();
  });

  it("blocks submissions when storage cannot be read", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("unavailable"); });
    render(<CollectorPage />);
    await screen.findAllByText(/unable to access browser storage/i);
    fireEvent.change(screen.getByLabelText(/payment amount/i), { target: { value: "10" } });
    fireEvent.submit(screen.getByLabelText(/payment amount/i).closest("form")!);
    expect(postAttempts).toHaveLength(0);
    expect(crypto.randomUUID).not.toHaveBeenCalled();
  });

  it("blocks new payments when saving an attempt fails", async () => {
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage unavailable"); });
    render(<CollectorPage />);
    await screen.findAllByText("Test Subscriber");
    expect(read).toHaveBeenCalledWith(STORAGE_KEY);
    const amount = screen.getByLabelText(/payment amount/i);
    fireEvent.change(amount, { target: { value: "10" } });
    const button = screen.getByRole("button", { name: /record payment/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(write).toHaveBeenCalledOnce();
    expect(await screen.findAllByText(/unable to safely save this payment attempt/i)).not.toHaveLength(0);
    expect(button.disabled).toBe(true);
    fireEvent.submit(amount.closest("form")!);
    expect(write).toHaveBeenCalledOnce();
    expect(postAttempts).toHaveLength(0);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("prevents rapid duplicate submissions while the request is pending", async () => {
    let resolvePost!: (response: Response) => void;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/bills") return apiResponse({ success: true, data: [sampleBill] });
      if (url === "/api/payments" && init?.method === "GET") return apiResponse({ success: true, data: [] });
      if (url === "/api/payments" && init?.method === "POST") {
        postAttempts.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => { resolvePost = resolve; });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    render(<CollectorPage />);
    await screen.findAllByText("Test Subscriber");
    const amount = screen.getByLabelText(/payment amount/i);
    fireEvent.change(amount, { target: { value: "10" } });
    const form = amount.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(postAttempts).toHaveLength(1);
    resolvePost(apiResponse(successfulPaymentResponse("interaction-idempotency-key")));
    await screen.findByText(RECEIPT_NUMBER);
  });

  it("rejects invalid and over-balance new payments", async () => {
    render(<CollectorPage />);
    await screen.findAllByText("Test Subscriber");
    const amount = screen.getByLabelText(/payment amount/i);
    const form = amount.closest("form")!;
    for (const value of ["0", "101"]) {
      fireEvent.change(amount, { target: { value } });
      expect((screen.getByRole("button", { name: /record payment/i }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.submit(form);
    }
    expect(postAttempts).toHaveLength(0);
    expect(crypto.randomUUID).not.toHaveBeenCalled();
  });

  it("restores the pending request in Strict Mode", async () => {
    const pending = { billId: sampleBill.id, amount: "10.00", notes: "Interaction retry test", idempotencyKey: "saved-key" };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
    render(<React.StrictMode><CollectorPage /></React.StrictMode>);
    await waitFor(() => expect((screen.getByLabelText(/payment amount/i) as HTMLInputElement).value).toBe("10.00"));
    expect((screen.getByLabelText(/notes/i) as HTMLTextAreaElement).value).toBe(pending.notes);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(pending));
    expect(crypto.randomUUID).not.toHaveBeenCalled();
  });

  it("keeps a confirmed payment locked until storage cleanup succeeds", async () => {
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("unavailable"); });
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/bills") return apiResponse({ success: true, data: [sampleBill] });
      if (url === "/api/payments" && init?.method === "GET") return apiResponse({ success: true, data: [] });
      if (url === "/api/payments" && init?.method === "POST") { postAttempts.push(JSON.parse(String(init.body))); return apiResponse(successfulPaymentResponse("interaction-idempotency-key")); }
      throw new Error(`Unexpected request: ${url}`);
    });
    render(<CollectorPage />);
    await screen.findAllByText("Test Subscriber");
    fireEvent.change(screen.getByLabelText(/payment amount/i), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findByText(RECEIPT_NUMBER);
    expect(sessionStorage.getItem(STORAGE_KEY)).not.toBeNull();
    fireEvent.submit(screen.getByLabelText(/payment amount/i).closest("form")!);
    expect(postAttempts).toHaveLength(1);
    remove.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: /clear saved attempt/i }));
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
