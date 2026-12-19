import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const agenda = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'A cada 10 minutos',
  parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 10 }] } } } });

const busca = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Leads sem resposta há 2h',
  parameters: { operation: 'executeQuery', query: "select l.whatsapp, l.nome, l.ramo, l.qualificacao,\n  (select coalesce(jsonb_agg(jsonb_build_object('autor', h.autor, 'texto', h.texto) order by h.id), '[]'::jsonb)\n     from (select id, autor, texto from public.engedomus_mensagens m where m.whatsapp = l.whatsapp order by id desc limit 12) h) as historico\nfrom public.engedomus_leads l\nwhere l.status = 'em_atendimento' and l.bot_ativo and l.followups_enviados = 0\n  and l.ultima_msg_agente_em is not null and l.ultima_msg_agente_em > l.ultima_msg_em\n  and l.ultima_msg_agente_em < now() - interval '2 hours'\n  and extract(hour from now() at time zone 'America/Sao_Paulo') between 8 and 18\n  and extract(isodow from now() at time zone 'America/Sao_Paulo') between 1 and 6\n  -- TESTE: s\u00f3 o n\u00famero do Vante. Na produ\u00e7\u00e3o, remover a linha abaixo.\n  and l.whatsapp in ('5544991834177', '554491834177')\nlimit 20", options: {} }, credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const monta = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Monta pedido de follow-up',
  parameters: { mode: 'runOnceForEachItem', jsCode: "const hist = (Array.isArray($json.historico) ? $json.historico : []).map(h => (h.autor === 'contato' ? 'Pessoa: ' : 'Engedomus: ') + h.texto).join('\\n');\nconst instr = 'Você é a assistente virtual da Engedomus (empresa de engenharia) no WhatsApp. A pessoa parou de responder há algumas horas. Escreva UMA mensagem curta (1 ou 2 frases), simpática e sem pressão, retomando de onde a conversa parou e fazendo a próxima pergunta que faltava. Não cumprimente de novo como se fosse a primeira vez, não fale de robô ou sistema, não invente informação. Responda só com o texto da mensagem.';\nconst body = { model: 'gpt-5.4-mini', messages: [ { role: 'system', content: instr }, { role: 'user', content: 'Conversa até agora:\\n' + hist } ] };\nreturn { json: { whatsapp: $json.whatsapp, body } };" } } });

const ia = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Escreve follow-up (OpenAI)',
  parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 60000 } },
  credentials: { openAiApi: { id: 'zBbCjOqCxYA7QQ8V', name: '@vante OpenAI account' } } } });

const le = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Pega texto do follow-up',
  parameters: { mode: 'runOnceForEachItem', jsCode: "const texto = String(($json.choices && $json.choices[0] && $json.choices[0].message.content) || '').trim() || 'Oi! Conseguiu ver minha última mensagem? Fico no aguardo para continuar 🙂';\nreturn { json: { whatsapp: $('Monta pedido de follow-up').item.json.whatsapp, texto } };" } } });

const marca = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Marca follow-up enviado',
  parameters: { operation: 'executeQuery', query: "with u as (\n  update public.engedomus_leads set followups_enviados = followups_enviados + 1, ultima_msg_agente_em = now()\n  where whatsapp = $1::text returning whatsapp\n), i as (\n  insert into public.engedomus_mensagens (whatsapp, autor, texto) values ($1::text, 'followup', $2::text) returning id\n)\nselect (select whatsapp from u) as whatsapp, $2::text as texto", options: { queryReplacement: '={{ [ $json.whatsapp, $json.texto ] }}' } }, credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const envia = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Envia follow-up (Evolution aviso-vante)',
  parameters: { method: 'POST', url: 'https://vt-evolution.wx0qbq.easypanel.host/message/sendText/aviso-vante-new', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ number: $json.whatsapp, text: $json.texto, delay: 1500 }) }}',
    options: { timeout: 30000, batching: { batch: { batchSize: 1, batchInterval: 2000 } } } },
  retryOnFail: true, maxTries: 3, waitBetweenTries: 3000, credentials: { httpHeaderAuth: { id: '5lHJkaeNve0NphjF', name: 'Evolution API - @Vante' } } } });

const invest = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Investimento parado há 4h após follow-up',
  parameters: { operation: 'executeQuery', query: "select l.whatsapp\nfrom public.engedomus_leads l\nwhere l.status = 'em_atendimento' and l.ramo = 'investimento' and l.followups_enviados >= 1\n  and l.ultima_msg_agente_em > l.ultima_msg_em\n  and l.ultima_msg_agente_em < now() - interval '4 hours'\n  and extract(hour from now() at time zone 'America/Sao_Paulo') between 8 and 18\n  -- TESTE: s\u00f3 o n\u00famero do Vante. Na produ\u00e7\u00e3o, remover a linha abaixo.\n  and l.whatsapp in ('5544991834177', '554491834177')\nlimit 20", options: {} }, credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const aviso = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'Avisa mesmo incompleto',
  parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: 'eAhevuGPjGIrkgiA' },
    workflowInputs: { mappingMode: 'defineBelow',
      value: { whatsapp: expr('{{ $json.whatsapp }}'), observacao: 'Qualificação incompleta: a pessoa parou de responder.' },
      matchingColumns: [],
      schema: [
        { id: 'whatsapp', displayName: 'whatsapp', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' },
        { id: 'observacao', displayName: 'observacao', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }
      ],
      attemptToConvertTypes: false, convertFieldsToString: true },
    mode: 'each', options: { waitForSubWorkflow: true } } } });

export default workflow('rafa-engedomus-followup-teste', 'Rafa Campanini | Follow-up (teste)')
  .add(agenda)
  .to(busca.to(monta.to(ia.to(le.to(marca.to(envia))))))
  .add(agenda)
  .to(invest.to(aviso));
