/**
 * brevo-api.ts — Client Brevo (Sendinblue) sem dependências externas
 *
 * Funções server-side para integração com a API Brevo v3.
 * Usa fetch nativo — não requer instalação de SDK.
 */

const BREVO_BASE = 'https://api.brevo.com/v3';

/** Adiciona contato à lista do Brevo */
export async function addContact(
    apiKey: string,
    email: string,
    listId: number,
    name?: string
): Promise<{ success: boolean; message: string }> {
    const body: any = {
        email,
        listIds: [listId],
        updateEnabled: true,
    };
    if (name) {
        body.attributes = { FIRSTNAME: name };
    }

    const res = await fetch(`${BREVO_BASE}/contacts`, {
        method: 'POST',
        headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
        },
        body: JSON.stringify(body),
    });

    if (res.ok || res.status === 204) {
        return { success: true, message: 'Contato adicionado com sucesso.' };
    }

    // 400 com code DUPLICATE_PARAMETER = contato já existe, tudo ok
    const data = await res.json().catch(() => ({}));
    if (res.status === 400 && data?.code === 'DUPLICATE_PARAMETER') {
        return { success: true, message: 'Contato já existia na lista.' };
    }

    return { success: false, message: data?.message || `Brevo error ${res.status}` };
}

/** Envia email transacional via Brevo. A chave opcional protege retries do Cron. */
export async function sendTransactionalEmail(
    apiKey: string,
    to: string,
    subject: string,
    htmlContent: string,
    senderEmail: string,
    senderName: string,
    idempotencyKey?: string
): Promise<{ success: boolean; message: string; messageId?: string; deliveryUnknown?: boolean; retryable?: boolean }> {
    const body = {
        sender: { email: senderEmail, name: senderName },
        to: [{ email: to }],
        subject,
        htmlContent,
        ...(idempotencyKey ? { headers: { idempotencyKey } } : {}),
    };

    try {
        const res = await fetch(`${BREVO_BASE}/smtp/email`, {
            method: 'POST',
            headers: {
                'api-key': apiKey,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15000),
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok) {
            return {
                success: true,
                message: 'Email enviado com sucesso.',
                messageId: typeof data?.messageId === 'string' ? data.messageId : undefined,
            };
        }

        // Brevo rejeita uma chave repetida dentro da janela de idempotência.
        // Isso significa que a tentativa original já foi processada.
        if (idempotencyKey && res.status === 400 && data?.code === 'duplicate_parameter') {
            return { success: true, message: 'Envio já processado pela Brevo (idempotência).' };
        }

        const message = data?.message || `Brevo error ${res.status}`;
        return {
            success: false,
            message,
            // 5xx pode ocorrer depois que o provedor aceitou a mensagem.
            deliveryUnknown: res.status >= 500,
            retryable: res.status === 429,
        };
    } catch {
        // Timeout/conexão perdida não prova que o provedor deixou de aceitar o envio.
        return {
            success: false,
            message: 'Tempo limite ou falha de conexão com a Brevo.',
            deliveryUnknown: true,
        };
    }
}

/** Testa conexão com Brevo — GET /v3/account */
export async function testConnection(
    apiKey: string
): Promise<{ success: boolean; message: string; accountName?: string }> {
    const res = await fetch(`${BREVO_BASE}/account`, {
        headers: {
            'api-key': apiKey,
            Accept: 'application/json',
        },
    });

    if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const name = data?.companyName || data?.firstName || 'conta';
        return { success: true, message: `Conectado: ${name}`, accountName: name };
    }

    if (res.status === 401) {
        return { success: false, message: 'API Key inválida ou sem permissão.' };
    }

    return { success: false, message: `Brevo error ${res.status}` };
}
