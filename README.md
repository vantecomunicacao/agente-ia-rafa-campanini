# Agente de IA Rafa Campanini (Engedomus)

Agente de WhatsApp da Engedomus, feito no n8n (auto.vantecomunicacao.com.br), pasta **Agente de IA Rafa Campanini**.

Ele conversa de forma natural, descobre quem é a pessoa e encaminha:

| Quem escreve | O que o agente faz |
|---|---|
| Fornecedor | Passa o WhatsApp do Compras: (43) 99149-0905, e manda o cartão de contato "Compras Engedomus" (só na primeira vez) |
| Currículo | Orienta enviar para contato@engedomus.com |
| Reclamação | Acolhe e orienta enviar para contato@engedomus.com (com endereço da obra e fotos) |
| Dúvida | Responde o que está no prompt; o resto vai para o e-mail |
| Cliente (engenharia ou investimento) | Pré-qualifica conversando e manda o aviso "Novo cliente" com resumo |

## Fluxos no n8n

| Fluxo | ID | O que faz |
|---|---|---|
| Rafa Campanini \| Agente Engedomus (teste) | 3yDpyu0fTu3qrdFS | Webhook `rafa-engedomus-teste`. Texto, áudio (transcrição) e imagem (descrição), espera 12 s para juntar mensagens, chama a OpenAI (`gpt-5.4-mini`, saída em JSON), salva e responde pela Evolution |
| Rafa Campanini \| Aviso de cliente | eAhevuGPjGIrkgiA | Sub-fluxo: marca o lead como entregue, desliga o robô para esse número e manda o aviso |
| Rafa Campanini \| Follow-up (teste) | FVcpcdyn6z9quQYk | A cada 10 min: 1 follow-up para quem parou há 2 h (seg-sáb, 8h-19h). Investimento parado 4 h depois do follow-up gera aviso mesmo incompleto |
| Rafa Campanini \| Instalação das tabelas (rodar 1x) | hH1faRsVSw6k2Hy2 | Cria as tabelas (já rodado) |

O roteador **WhatsApp Aviso Vante \| Roteador de Mensagem Webhook** (kaPPaxBsg6swKZzR) tem a regra "Rafa Engedomus (teste)" no topo, que manda o número do Vante para este agente. O número saiu da regra Dra Denise durante o teste; a versão anterior do roteador é a `3b2ca157`.

## Banco

Mesmo Supabase da Campa Inc (credencial n8n "@campa-inc Postgres account"), tabelas `engedomus_leads` e `engedomus_mensagens`. Ver `sql/`.

## Teste

Hoje tudo roda só no número do Vante, pela instância Evolution `aviso-vante-new`, e o aviso também vai para o Vante. Mande **reiniciar conversa** para apagar o histórico e começar de novo.

## Para ir para produção

1. Conectar o 43 3037-9430 (YCloud ou outra) e trocar o envio/recebimento.
2. Tirar a trava de teste (`PERMITIDOS` no nó "Normaliza mensagem" e a linha `whatsapp in (...)` nos SQL do follow-up).
3. Trocar `DESTINO` no nó "Monta aviso" para o WhatsApp do Rafa, e trocar os envios (texto e cartão de contato) da Evolution para a YCloud.
4. Colocar a base de conhecimento do Rafa no prompt (`prompts/`).
5. Devolver o número do Vante à regra Dra Denise no roteador.

## Pastas

- `prompts/`: prompt do agente
- `sql/`: criação das tabelas
- `n8n/`: código (Workflow SDK) dos fluxos do agente e do follow-up
