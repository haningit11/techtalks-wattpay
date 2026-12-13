
export type Subscriber = {
  id: string;
  fullName: string;
  phoneNumber: string;
  address: string;
  buildingId: string;
  routeId: string;
  userId: string | null;
  isActive: boolean;
  building: { id: string; name: string };
  route: { id: string; name: string; isActive: boolean };
};

export class SubscriberRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "SubscriberRequestError";
  }
}

export async function subscriberRequest<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, options);
  const json = await response.json().catch(() => null);

  if (!response.ok || !json?.success) {
    throw new SubscriberRequestError(
      json?.error?.message ??
        "Unable to complete the request. Please try again.",
      response.status,
      json?.error?.code,
    );
  }

  return json.data as T;
}
