import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { PedidoPublicoMimo } from '@/components/mimo-pedido-publico';
export const Route = createFileRoute('/mimo/pedido-publico')({ validateSearch: z.object({ token: z.string() }), component: PedidoPublicoMimo });
