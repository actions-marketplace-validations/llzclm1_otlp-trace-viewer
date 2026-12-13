// Sample NDJSON (2 traces: one failing checkout with stacktrace, one healthy search)
export const SAMPLE_OTLP_JSON = [
  JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'api-gateway' } }],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                spanId: '00f067aa0ba902b7',
                name: 'POST /api/v1/checkout',
                kind: 2,
                startTimeUnixNano: '1734000000000000000',
                endTimeUnixNano: '1734000000485000000',
                status: { code: 2, message: 'Payment provider timeout' },
                attributes: [
                  { key: 'http.method', value: { stringValue: 'POST' } },
                  { key: 'http.status_code', value: { intValue: '504' } },
                  { key: 'user.tier', value: { stringValue: 'enterprise' } },
                ],
              },
              {
                traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                spanId: '11a167aa0ba902c1',
                parentSpanId: '00f067aa0ba902b7',
                name: 'auth.verifyJWT',
                kind: 1,
                startTimeUnixNano: '1734000000012000000',
                endTimeUnixNano: '1734000000038000000',
                status: { code: 1 },
                attributes: [{ key: 'auth.issuer', value: { stringValue: 'clerk.prod' } }],
              },
            ],
          },
        ],
      },
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'order-service' } }],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                spanId: '22b267aa0ba902d2',
                parentSpanId: '00f067aa0ba902b7',
                name: 'grpc.OrderService/CreateOrder',
                kind: 2,
                startTimeUnixNano: '1734000000045000000',
                endTimeUnixNano: '1734000000478000000',
                status: { code: 2, message: 'Upstream payment failed' },
                attributes: [{ key: 'order.items_count', value: { intValue: '3' } }],
              },
              {
                traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                spanId: '33c367aa0ba902e3',
                parentSpanId: '22b267aa0ba902d2',
                name: 'postgres.INSERT orders',
                kind: 3,
                startTimeUnixNano: '1734000000055000000',
                endTimeUnixNano: '1734000000110000000',
                status: { code: 1 },
                attributes: [
                  { key: 'db.system', value: { stringValue: 'postgresql' } },
                  { key: 'db.statement', value: { stringValue: 'INSERT INTO orders ...' } },
                ],
              },
            ],
          },
        ],
      },
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'payment-worker' } }],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
                spanId: '44d467aa0ba902f4',
                parentSpanId: '22b267aa0ba902d2',
                name: 'stripe.charges.create',
                kind: 3,
                startTimeUnixNano: '1734000000118000000',
                endTimeUnixNano: '1734000000472000000',
                status: { code: 2, message: 'ETIMEDOUT after 350ms' },
                attributes: [
                  { key: 'http.url', value: { stringValue: 'https://api.stripe.com/v1/charges' } },
                  { key: 'retry.attempt', value: { intValue: '2' } },
                ],
                events: [
                  {
                    name: 'exception',
                    timeUnixNano: '1734000000470000000',
                    attributes: [
                      { key: 'exception.type', value: { stringValue: 'SocketTimeoutError' } },
                      { key: 'exception.message', value: { stringValue: 'connect ETIMEDOUT 54.187.205.235:443' } },
                      {
                        key: 'exception.stacktrace',
                        value: {
                          stringValue:
                            'SocketTimeoutError: connect ETIMEDOUT 54.187.205.235:443\n    at StripeClient.charge (/app/workers/payment.ts:142:11)\n    at OrderProcessor.handle (/app/services/order.ts:88:22)',
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  }),
  JSON.stringify({
    resourceSpans: [
      {
        resource: {
          attributes: [{ key: 'service.name', value: { stringValue: 'search-api' } }],
        },
        scopeSpans: [
          {
            spans: [
              {
                traceId: '9ab12f3577b34da6a3ce929d0e0e9911',
                spanId: '99f067aa0ba90111',
                name: 'GET /api/v1/products?q=keyboard',
                kind: 2,
                startTimeUnixNano: '1734000005000000000',
                endTimeUnixNano: '1734000005042000000',
                status: { code: 1 },
                attributes: [
                  { key: 'http.status_code', value: { intValue: '200' } },
                  { key: 'cache.hit', value: { boolValue: true } },
                ],
              },
              {
                traceId: '9ab12f3577b34da6a3ce929d0e0e9911',
                spanId: '99f067aa0ba90222',
                parentSpanId: '99f067aa0ba90111',
                name: 'redis.GET search:keyboard',
                kind: 3,
                startTimeUnixNano: '1734000005004000000',
                endTimeUnixNano: '1734000005011000000',
                status: { code: 1 },
                attributes: [{ key: 'db.system', value: { stringValue: 'redis' } }],
              },
            ],
          },
        ],
      },
    ],
  }),
].join('\n');
