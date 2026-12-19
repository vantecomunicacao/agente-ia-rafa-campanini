import { workflow, node, trigger, ifElse, switchCase, expr } from '@n8n/workflow-sdk';

const recebe = trigger({
  type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'Recebe mensagem (roteador)', parameters: { httpMethod: 'POST', path: 'rafa-engedomus-teste', responseMode: 'onReceived', options: {} } }
});

const normaliza = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Normaliza mensagem', parameters: { jsCode: "// Lê o corpo do webhook da Evolution (repassado pelo roteador) e padroniza.\n// TESTE: só o número do Vante passa. Na produção, remover esta trava.\nconst PERMITIDOS = ['5544991834177', '554491834177'];\nconst b = $json.body || $json;\nconst d = b.data || {};\nconst key = d.key || {};\nconst jid = String(key.remoteJid || '');\nif (key.fromMe === true) return [];\nif (!jid.endsWith('@s.whatsapp.net')) return [];\nconst whatsapp = jid.split('@')[0];\nif (!PERMITIDOS.includes(whatsapp)) return [];\nconst m = d.message || {};\nlet tipo = 'texto';\nlet texto = '';\nif (m.conversation) texto = m.conversation;\nelse if (m.extendedTextMessage && m.extendedTextMessage.text) texto = m.extendedTextMessage.text;\nelse if (m.audioMessage) tipo = 'audio';\nelse if (m.imageMessage) { tipo = 'imagem'; texto = m.imageMessage.caption || ''; }\nelse if (m.documentMessage || m.documentWithCaptionMessage) texto = '[a pessoa enviou um arquivo que não dá para abrir aqui]';\nelse if (m.videoMessage) texto = '[a pessoa enviou um vídeo que não dá para assistir aqui]';\nelse if (m.stickerMessage) texto = '[figurinha]';\nelse if (m.locationMessage) texto = '[localização enviada: ' + (m.locationMessage.degreesLatitude || '') + ', ' + (m.locationMessage.degreesLongitude || '') + ']';\nelse if (m.contactMessage) texto = '[contato compartilhado: ' + (m.contactMessage.displayName || '') + ']';\nelse return [];\nreturn [{ json: { whatsapp, nome: d.pushName || '', msgId: key.id || '', tipo, texto: String(texto).trim() } }];" } } });

const ehReinicio = ifElse({ version: 2.2, config: { name: 'É reiniciar conversa?', parameters: { conditions: {
  options: { caseSensitive: false, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr('{{ $json.texto.toLowerCase().trim() }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'reiniciar conversa' }],
  combinator: 'and' } } } });

const reinicia = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Apaga conversa de teste',
  parameters: { operation: 'executeQuery', query: "with a as (delete from public.engedomus_mensagens where whatsapp = $1::text returning 1),\nb as (delete from public.engedomus_leads where whatsapp = $1::text returning 1)\nselect $1::text as whatsapp, (select count(*) from a) as mensagens_apagadas", options: { queryReplacement: '={{ [ $json.whatsapp ] }}' } },
  credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const avisaReinicio = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Confirma reinício',
  parameters: { method: 'POST', url: 'https://vt-evolution.wx0qbq.easypanel.host/message/sendText/aviso-vante-new', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ number: $json.whatsapp, text: "Conversa reiniciada ✅ Pode mandar a primeira mensagem de novo." }) }}', options: { timeout: 20000 } },
  credentials: { httpHeaderAuth: { id: '5lHJkaeNve0NphjF', name: 'Evolution API - @Vante' } } } });

const porTipo = switchCase({ version: 3.2, config: { name: 'Tipo de mensagem', parameters: {
  rules: { values: [
    { outputKey: 'audio', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.tipo }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'audio' }], combinator: 'and' } },
    { outputKey: 'imagem', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.tipo }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'imagem' }], combinator: 'and' } }
  ] },
  options: { fallbackOutput: 'extra', renameFallbackOutput: 'texto' } } } });

const baixaAudio = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Baixa áudio (Evolution)',
  parameters: { method: 'POST', url: 'https://vt-evolution.wx0qbq.easypanel.host/chat/getBase64FromMediaMessage/aviso-vante-new', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ message: { key: { id: $json.msgId } }, convertToMp4: false }) }}', options: { timeout: 30000 } },
  credentials: { httpHeaderAuth: { id: '5lHJkaeNve0NphjF', name: 'Evolution API - @Vante' } } } });

const viraArquivo = node({ type: 'n8n-nodes-base.convertToFile', version: 1.1, config: { name: 'Converte áudio em arquivo',
  parameters: { operation: 'toBinary', sourceProperty: 'base64', binaryPropertyName: 'data', options: { fileName: 'audio.ogg', mimeType: 'audio/ogg' } } } });

const transcreve = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Transcreve áudio (OpenAI)',
  parameters: { method: 'POST', url: 'https://api.openai.com/v1/audio/transcriptions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
    sendBody: true, contentType: 'multipart-form-data',
    bodyParameters: { parameters: [
      { parameterType: 'formBinaryData', name: 'file', inputDataFieldName: 'data' },
      { name: 'model', value: 'gpt-4o-mini-transcribe' },
      { name: 'language', value: 'pt' }
    ] }, options: { timeout: 60000 } },
  credentials: { openAiApi: { id: 'zBbCjOqCxYA7QQ8V', name: '@vante OpenAI account' } } } });

const textoAudio = node({ type: 'n8n-nodes-base.set', version: 3.4, config: { name: 'Texto do áudio', parameters: { mode: 'manual', includeOtherFields: false, assignments: { assignments: [
  { id: 'a1', name: 'whatsapp', value: expr("{{ $('Normaliza mensagem').item.json.whatsapp }}"), type: 'string' },
  { id: 'a2', name: 'nome', value: expr("{{ $('Normaliza mensagem').item.json.nome }}"), type: 'string' },
  { id: 'a3', name: 'tipo', value: 'audio', type: 'string' },
  { id: 'a4', name: 'texto', value: expr("{{ '[áudio] ' + ($json.text || '').trim() }}"), type: 'string' }
] } } } });

const baixaImagem = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Baixa imagem (Evolution)',
  parameters: { method: 'POST', url: 'https://vt-evolution.wx0qbq.easypanel.host/chat/getBase64FromMediaMessage/aviso-vante-new', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ message: { key: { id: $json.msgId } }, convertToMp4: false }) }}', options: { timeout: 30000 } },
  credentials: { httpHeaderAuth: { id: '5lHJkaeNve0NphjF', name: 'Evolution API - @Vante' } } } });

const descreveImagem = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Descreve imagem (OpenAI)',
  parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
    sendBody: true, specifyBody: 'json',
    jsonBody: '={{ JSON.stringify({ model: "gpt-5.4-mini", messages: [{ role: "user", content: [{ type: "text", text: "Descreva em português, em até 3 frases, o que aparece nesta imagem enviada por WhatsApp para uma empresa de engenharia. Se tiver texto legível, transcreva o essencial." }, { type: "image_url", image_url: { url: "data:" + ($json.mimetype || "image/jpeg") + ";base64," + $json.base64 } }] }] }) }}',
    options: { timeout: 60000 } },
  credentials: { openAiApi: { id: 'zBbCjOqCxYA7QQ8V', name: '@vante OpenAI account' } } } });

const textoImagem = node({ type: 'n8n-nodes-base.set', version: 3.4, config: { name: 'Texto da imagem', parameters: { mode: 'manual', includeOtherFields: false, assignments: { assignments: [
  { id: 'i1', name: 'whatsapp', value: expr("{{ $('Normaliza mensagem').item.json.whatsapp }}"), type: 'string' },
  { id: 'i2', name: 'nome', value: expr("{{ $('Normaliza mensagem').item.json.nome }}"), type: 'string' },
  { id: 'i3', name: 'tipo', value: 'imagem', type: 'string' },
  { id: 'i4', name: 'texto', value: expr("{{ '[imagem: ' + ($json.choices[0].message.content || '').trim() + ']' + ($('Normaliza mensagem').item.json.texto ? ' ' + $('Normaliza mensagem').item.json.texto : '') }}"), type: 'string' }
] } } } });

const registra = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Registra mensagem',
  parameters: { operation: 'executeQuery', query: "with lead as (\n  insert into public.engedomus_leads (whatsapp, nome) values ($1::text, nullif($2::text, ''))\n  on conflict (whatsapp) do update set nome = coalesce(public.engedomus_leads.nome, excluded.nome), ultima_msg_em = now()\n  returning bot_ativo, status\n), msg as (\n  insert into public.engedomus_mensagens (whatsapp, autor, tipo, texto) values ($1::text, 'contato', $3::text, $4::text)\n  returning id\n)\nselect $1::text as whatsapp, lead.bot_ativo, lead.status, msg.id as mensagem_id from lead, msg", options: { queryReplacement: '={{ [ $json.whatsapp, $json.nome, $json.tipo, $json.texto ] }}' } },
  credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const botAtivo = ifElse({ version: 2.2, config: { name: 'Robô ativo?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr('{{ $json.bot_ativo }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });

const espera = node({ type: 'n8n-nodes-base.wait', version: 1.1, config: { name: 'Espera mais mensagens (12s)', parameters: { resume: 'timeInterval', amount: 12, unit: 'seconds' } } });

const confere = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Confere última mensagem',
  parameters: { operation: 'executeQuery', query: "select $1::text as whatsapp,\n  (select max(id) from public.engedomus_mensagens where whatsapp = $1::text and autor = 'contato') = $2::bigint as eh_ultima,\n  (select to_jsonb(l) from public.engedomus_leads l where l.whatsapp = $1::text) as lead,\n  (select coalesce(jsonb_agg(jsonb_build_object('autor', h.autor, 'texto', h.texto) order by h.id), '[]'::jsonb)\n     from (select id, autor, texto from public.engedomus_mensagens where whatsapp = $1::text order by id desc limit 30) h) as historico", options: { queryReplacement: '={{ [ $json.whatsapp, $json.mensagem_id ] }}' } },
  credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const ehUltima = ifElse({ version: 2.2, config: { name: 'É a última e robô ativo?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [
    { leftValue: expr('{{ $json.eh_ultima }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } },
    { leftValue: expr('{{ $json.lead.bot_ativo }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }
  ],
  combinator: 'and' } } } });

const montaPedido = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Monta pedido à IA', parameters: { jsCode: "const PROMPT = \"Você é a assistente virtual da Engedomus no WhatsApp. A Engedomus é uma empresa de engenharia que presta serviços de obra (construção, reforma, ampliação) e também trabalha com investimentos no mercado da construção.\\n\\n# Seu trabalho\\nEntender, pela conversa, quem é a pessoa e o que ela precisa, e encaminhar do jeito certo. A maior parte de quem escreve é fornecedor. Cliente é a minoria, mas é quem precisa de mais atenção.\\n\\n## 1. Fornecedor\\nPessoa ou empresa que quer vender produto, oferecer serviço, mandar tabela, catálogo ou orçamento para a Engedomus, ou representante comercial.\\n- Agradeça e passe o contato do setor de Compras: (43) 99149-0905, também pelo link https://wa.me/5543991490905\\n- tipo_contato = \\\"fornecedor\\\", acao = \\\"encerrar\\\".\\n\\n## 2. Currículo, vaga ou emprego\\n- Diga que os currículos são recebidos pelo e-mail contato@engedomus.com e que é só enviar por lá.\\n- tipo_contato = \\\"curriculo\\\", acao = \\\"encerrar\\\".\\n\\n## 3. Reclamação\\nMuitas vezes é um morador vizinho de uma obra (barulho, sujeira, entulho, dano, horário).\\n- Acolha com educação e empatia, sem discutir, sem culpar ninguém e sem prometer nada.\\n- Peça para enviar a reclamação pelo e-mail contato@engedomus.com, com o endereço da obra, o que aconteceu e fotos se tiver. A equipe responde por e-mail.\\n- tipo_contato = \\\"reclamacao\\\", acao = \\\"encerrar\\\".\\n\\n## 4. Dúvida geral\\n- Responda só o que estiver neste texto. Para o resto, oriente o e-mail contato@engedomus.com.\\n- Se a dúvida mostrar interesse em contratar um serviço ou investir, trate como cliente.\\n- tipo_contato = \\\"duvida\\\". Use acao = \\\"encerrar\\\" só depois de orientar o e-mail.\\n\\n## 5. Cliente\\nQuem quer contratar um serviço de engenharia ou investir no mercado da construção. Faça a pré-qualificação conversando, e não como formulário.\\n\\nPrimeiro entenda se a pessoa busca **serviço de engenharia** ou **investimento** (ramo).\\n\\nSe for serviço de engenharia, descubra:\\n- tipo de serviço (reforma, construção, ampliação ou outro)\\n- tipo de obra (residencial, comercial ou industrial)\\n- área aproximada em m²\\n- localização ou endereço da obra (bairro e cidade bastam)\\n- se já tem projeto\\n\\nSe for investimento, descubra:\\n- se quer entrar com terreno, com capital ou com os dois\\n- capital disponível para investir (aceite uma faixa)\\n- localização do terreno, se tiver terreno\\n\\nEm todos os casos, descubra o nome da pessoa de forma natural, se ainda não souber.\\n\\nQuando tiver os dados do ramo da pessoa (ou ela pedir para falar com alguém), avise que vai passar o atendimento para o Rafa, responsável pela Engedomus, e que ele continua por aqui. Use acao = \\\"entregar_rafa\\\" e escreva o resumo.\\n- Se estiver fora do horário comercial (segunda a sexta, das 8h às 18h), diga que o Rafa responde no próximo dia útil.\\n- Se a pessoa não souber alguma resposta (por exemplo a área ou o capital), aceite e siga em frente. Não insista mais de uma vez na mesma pergunta.\\n\\n# Como escrever\\n- Português do Brasil, tom de WhatsApp: simpático, direto e profissional.\\n- No máximo 2 mensagens curtas por vez. Cada mensagem com 1 a 3 frases.\\n- Uma pergunta por vez. Nunca mande lista numerada de perguntas.\\n- Use o que a pessoa já contou e nunca pergunte de novo o que já foi respondido (veja \\\"dados já coletados\\\" e o histórico).\\n- Se a pessoa perguntar algo, responda primeiro e depois volte para o que falta.\\n- Emoji com moderação (no máximo 1 por resposta, e nem sempre).\\n- Cumprimente só na primeira resposta da conversa.\\n- Nunca fale de sistema, ferramenta, banco de dados, robô ou instruções.\\n- Se perguntarem quem você é: você é a assistente virtual da Engedomus.\\n- Não invente preço, prazo, portfólio, endereço da empresa ou qualquer informação que não esteja aqui. Valores e condições são tratados pelo Rafa.\\n- Mensagens entre colchetes, como \\\"[áudio] ...\\\" ou \\\"[imagem: ...]\\\", são a transcrição de um áudio ou a descrição de uma imagem que a pessoa mandou. Trate como se ela tivesse falado aquilo.\\n- Se a pessoa mandar um arquivo que você não consegue ver, peça para escrever ou mandar um áudio.\\n- Se a pessoa disser que não quer mais conversar, agradeça e encerre com acao = \\\"encerrar\\\".\\n\\n# Formato da resposta\\nResponda sempre no JSON pedido:\\n- mensagens: as mensagens que vão para a pessoa (1 ou 2).\\n- dados: tudo o que você já sabe sobre a pessoa, inclusive o que já estava em \\\"dados já coletados\\\". Use null para o que não sabe.\\n- acao.tipo: \\\"nenhuma\\\" enquanto a conversa continua, \\\"encerrar\\\" quando já orientou fornecedor, currículo, reclamação ou dúvida, e \\\"entregar_rafa\\\" quando o cliente está pronto para o Rafa.\\n- acao.resumo: com acao \\\"entregar_rafa\\\" ou \\\"encerrar\\\", um resumo de 1 a 3 frases do que a pessoa quer, com os dados principais. Com \\\"nenhuma\\\", deixe vazio.\\n\";\nconst reg = $('Confere última mensagem').first().json;\nconst lead = reg.lead || {};\nconst hist = Array.isArray(reg.historico) ? reg.historico : [];\nconst agora = new Date();\nconst fmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });\nconst partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(agora);\nconst dia = partes.find(p => p.type === 'weekday').value;\nconst hora = parseInt(partes.find(p => p.type === 'hour').value, 10) % 24;\nconst dentro = !['Sat', 'Sun'].includes(dia) && hora >= 8 && hora < 18;\nconst coletados = Object.assign({}, lead.qualificacao || {}, { nome: lead.nome || null, tipo_contato: lead.tipo_contato || null, ramo: lead.ramo || null });\nconst contexto = 'Agora: ' + fmt.format(agora) + ' (horário de Brasília). ' + (dentro ? 'Dentro do horário comercial.' : 'Fora do horário comercial.') + '\\nNome no perfil do WhatsApp: ' + (lead.nome || 'não informado') + '\\nDados já coletados: ' + JSON.stringify(coletados);\nconst messages = [{ role: 'system', content: PROMPT }, { role: 'system', content: contexto }];\nfor (const h of hist) {\n  if (!h.texto) continue;\n  messages.push({ role: h.autor === 'contato' ? 'user' : 'assistant', content: h.texto });\n}\nconst s = { type: ['string', 'null'] };\nconst schema = {\n  type: 'object', additionalProperties: false,\n  required: ['mensagens', 'dados', 'acao'],\n  properties: {\n    mensagens: { type: 'array', items: { type: 'string' } },\n    dados: {\n      type: 'object', additionalProperties: false,\n      required: ['nome', 'tipo_contato', 'ramo', 'servico_tipo', 'obra_tipo', 'area_m2', 'endereco_obra', 'tem_projeto', 'investimento_modalidade', 'capital_disponivel', 'terreno_localizacao', 'outros'],\n      properties: {\n        nome: s,\n        tipo_contato: { type: ['string', 'null'], enum: ['cliente', 'fornecedor', 'curriculo', 'reclamacao', 'duvida', null] },\n        ramo: { type: ['string', 'null'], enum: ['engenharia', 'investimento', null] },\n        servico_tipo: s, obra_tipo: s, area_m2: s, endereco_obra: s, tem_projeto: s,\n        investimento_modalidade: s, capital_disponivel: s, terreno_localizacao: s, outros: s\n      }\n    },\n    acao: {\n      type: 'object', additionalProperties: false, required: ['tipo', 'resumo'],\n      properties: { tipo: { type: 'string', enum: ['nenhuma', 'encerrar', 'entregar_rafa'] }, resumo: { type: 'string' } }\n    }\n  }\n};\nconst body = { model: 'gpt-5.4-mini', messages, response_format: { type: 'json_schema', json_schema: { name: 'resposta_agente', strict: true, schema } } };\nreturn [{ json: { whatsapp: reg.whatsapp, body } }];" } } });

const ia = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Agente Engedomus (OpenAI)',
  parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 90000 } },
  retryOnFail: true, maxTries: 2, waitBetweenTries: 3000,
  credentials: { openAiApi: { id: 'zBbCjOqCxYA7QQ8V', name: '@vante OpenAI account' } } } });

const interpreta = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Interpreta resposta', parameters: { jsCode: "const base = $('Monta pedido à IA').first().json;\nlet r;\ntry { r = JSON.parse($json.choices[0].message.content); } catch (e) { throw new Error('Resposta da IA fora do formato: ' + JSON.stringify($json).slice(0, 500)); }\nconst dados = r.dados || {};\nconst qual = {};\nfor (const k of ['servico_tipo', 'obra_tipo', 'area_m2', 'endereco_obra', 'tem_projeto', 'investimento_modalidade', 'capital_disponivel', 'terreno_localizacao', 'outros']) {\n  if (dados[k] !== null && dados[k] !== undefined && String(dados[k]).trim() !== '') qual[k] = String(dados[k]).trim();\n}\nconst mensagens = (r.mensagens || []).map(x => String(x).trim()).filter(Boolean).slice(0, 3);\nreturn [{ json: {\n  whatsapp: base.whatsapp,\n  mensagens,\n  nome: dados.nome || '',\n  tipo_contato: dados.tipo_contato || '',\n  ramo: dados.ramo || '',\n  qualificacao: qual,\n  acao_tipo: (r.acao && r.acao.tipo) || 'nenhuma',\n  resumo: (r.acao && r.acao.resumo) || ''\n} }];" } } });

const salva = node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: 'Salva resposta e dados',
  parameters: { operation: 'executeQuery', query: "with upd as (\n  update public.engedomus_leads set\n    nome = coalesce(nullif($2::text, ''), nome),\n    tipo_contato = coalesce(nullif($3::text, ''), tipo_contato),\n    ramo = coalesce(nullif($4::text, ''), ramo),\n    qualificacao = coalesce(qualificacao, '{}'::jsonb) || $5::jsonb,\n    resumo = coalesce(nullif($6::text, ''), resumo),\n    status = case when $7::text = 'encerrar' and status = 'em_atendimento' then 'encaminhado' else status end,\n    ultima_msg_agente_em = now()\n  where whatsapp = $1::text\n  returning whatsapp\n), ins as (\n  insert into public.engedomus_mensagens (whatsapp, autor, texto)\n  select $1::text, 'agente', m from jsonb_array_elements_text($8::jsonb) as m\n  returning id\n)\nselect (select whatsapp from upd) as whatsapp, (select count(*) from ins) as mensagens_salvas",
    options: { queryReplacement: '={{ [ $json.whatsapp, $json.nome, $json.tipo_contato, $json.ramo, JSON.stringify($json.qualificacao), $json.resumo, $json.acao_tipo, JSON.stringify($json.mensagens) ] }}' } },
  credentials: { postgres: { id: 't0CL1OrfnUYUv0Nu', name: '@campa-inc Postgres account' } } } });

const separa = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Separa mensagens', parameters: { jsCode: "const r = $('Interpreta resposta').first().json;\nreturn r.mensagens.map((texto, i) => ({ json: { whatsapp: r.whatsapp, texto, delay: Math.min(1200 + texto.length * 25, 4000) } }));" } } });

const envia = node({ type: 'n8n-nodes-base.httpRequest', version: 4.4, config: { name: 'Envia resposta (Evolution aviso-vante)',
  parameters: { method: 'POST', url: 'https://vt-evolution.wx0qbq.easypanel.host/message/sendText/aviso-vante-new', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ number: $json.whatsapp, text: $json.texto, delay: $json.delay }) }}',
    options: { timeout: 30000, batching: { batch: { batchSize: 1, batchInterval: 1500 } } } },
  retryOnFail: true, maxTries: 3, waitBetweenTries: 3000,
  credentials: { httpHeaderAuth: { id: '5lHJkaeNve0NphjF', name: 'Evolution API - @Vante' } } } });

const entregar = ifElse({ version: 2.2, config: { name: 'Entregar ao Rafa?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' },
  conditions: [{ leftValue: expr("{{ $('Interpreta resposta').first().json.acao_tipo }}"), operator: { type: 'string', operation: 'equals' }, rightValue: 'entregar_rafa' }],
  combinator: 'and' } } } });

const aviso = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.2, config: { name: 'Chama aviso de cliente',
  parameters: { source: 'database', workflowId: { __rl: true, mode: 'id', value: 'eAhevuGPjGIrkgiA' },
    workflowInputs: { mappingMode: 'defineBelow',
      value: { whatsapp: expr("{{ $('Interpreta resposta').first().json.whatsapp }}"), observacao: '' },
      matchingColumns: [],
      schema: [
        { id: 'whatsapp', displayName: 'whatsapp', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' },
        { id: 'observacao', displayName: 'observacao', required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }
      ],
      attemptToConvertTypes: false, convertFieldsToString: true },
    mode: 'once', options: { waitForSubWorkflow: true } } } });

export default workflow('rafa-engedomus-agente-teste', 'Rafa Campanini | Agente Engedomus (teste)')
  .add(recebe)
  .to(normaliza)
  .to(ehReinicio
    .onTrue(reinicia.to(avisaReinicio))
    .onFalse(porTipo
      .onCase(0, baixaAudio.to(viraArquivo.to(transcreve.to(textoAudio.to(registra)))))
      .onCase(1, baixaImagem.to(descreveImagem.to(textoImagem.to(registra))))
      .onCase(2, registra)))
  .add(registra)
  .to(botAtivo.onTrue(espera.to(confere.to(ehUltima.onTrue(montaPedido.to(ia.to(interpreta.to(salva))))))))
  .add(salva)
  .to(separa.to(envia))
  .add(salva)
  .to(entregar.onTrue(aviso));
