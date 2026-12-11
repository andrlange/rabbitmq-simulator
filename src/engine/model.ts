/** Core AMQP 0-9-1 domain types used by the engine. */

export type ExchangeType = "direct" | "fanout" | "topic" | "headers";

export type HeaderValue =
  | string
  | number
  | boolean
  | null
  | readonly HeaderValue[]
  | { readonly [key: string]: HeaderValue };

export type Headers = Record<string, HeaderValue>;
export type Arguments = Record<string, HeaderValue>;

export interface ExchangeDef {
  name: string;
  type: ExchangeType;
  durable: boolean;
  autoDelete: boolean;
  internal: boolean;
  /** e.g. { "alternate-exchange": "unrouted" } */
  arguments: Arguments;
}

export interface BindingDef {
  source: string;
  destination: string;
  destinationType: "queue" | "exchange";
  routingKey: string;
  arguments: Arguments;
}

export interface MessageProperties {
  deliveryMode?: 1 | 2;
  priority?: number;
  /** Per-message TTL in milliseconds, as a string (AMQP 0-9-1 semantics). */
  expiration?: string;
  headers?: Headers;
  correlationId?: string;
  replyTo?: string;
  messageId?: string;
  timestamp?: number;
  type?: string;
  contentType?: string;
}

export interface Message {
  /** Simulator-internal id, stable across dead-lettering. */
  readonly id: number;
  exchange: string;
  routingKey: string;
  properties: MessageProperties;
  bodySize: number;
  body?: string;
  publishedAt: number;
}

/** AMQP reply codes used by the simulator. */
export const ReplyCode = {
  NO_ROUTE: 312,
  ACCESS_REFUSED: 403,
  NOT_FOUND: 404,
  RESOURCE_LOCKED: 405,
  PRECONDITION_FAILED: 406,
  NOT_ALLOWED: 530,
  NOT_IMPLEMENTED: 540,
} as const;

export type ReplyCode = (typeof ReplyCode)[keyof typeof ReplyCode];

export class AmqpError extends Error {
  constructor(
    readonly code: ReplyCode,
    message: string,
  ) {
    super(message);
    this.name = "AmqpError";
  }
}
