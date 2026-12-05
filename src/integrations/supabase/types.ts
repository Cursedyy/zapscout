export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      agente_templates: {
        Row: {
          cargo: string
          created_at: string
          diferenciais: string
          horario_fim: string
          horario_inicio: string
          horario_modo: string
          id: string
          mensagem_boas_vindas: string
          mensagens_para_escalar: number
          nicho: string
          nome: string
          nome_agencia: string
          nome_agente: string
          objetivos: NonNullable<Json>
          restricoes: string
          servicos: string
          tom: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cargo?: string
          created_at?: string
          diferenciais?: string
          horario_fim?: string
          horario_inicio?: string
          horario_modo?: string
          id?: string
          mensagem_boas_vindas?: string
          mensagens_para_escalar?: number
          nicho?: string
          nome: string
          nome_agencia?: string
          nome_agente?: string
          objetivos?: NonNullable<Json>
          restricoes?: string
          servicos?: string
          tom?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cargo?: string
          created_at?: string
          diferenciais?: string
          horario_fim?: string
          horario_inicio?: string
          horario_modo?: string
          id?: string
          mensagem_boas_vindas?: string
          mensagens_para_escalar?: number
          nicho?: string
          nome?: string
          nome_agencia?: string
          nome_agente?: string
          objetivos?: NonNullable<Json>
          restricoes?: string
          servicos?: string
          tom?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      aquecimento_chips: {
        Row: {
          ativo: boolean
          created_at: string
          dia_referencia: string | null
          dias_semana: number[]
          duracao_dias: number
          horario_fim: string
          horario_inicio: string
          id: string
          iniciado_em: string | null
          intensidade: string
          mensagens_hoje: number
          nome: string | null
          numero_destino: string | null
          proximo_envio_em: string | null
          status: string
          tipo_mensagem: string
          total_enviadas: number
          ultimo_envio_em: string | null
          ultimo_erro: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          created_at?: string
          dia_referencia?: string | null
          dias_semana?: number[]
          duracao_dias?: number
          horario_fim?: string
          horario_inicio?: string
          id?: string
          iniciado_em?: string | null
          intensidade?: string
          mensagens_hoje?: number
          nome?: string | null
          numero_destino?: string | null
          proximo_envio_em?: string | null
          status?: string
          tipo_mensagem?: string
          total_enviadas?: number
          ultimo_envio_em?: string | null
          ultimo_erro?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          dia_referencia?: string | null
          dias_semana?: number[]
          duracao_dias?: number
          horario_fim?: string
          horario_inicio?: string
          id?: string
          iniciado_em?: string | null
          intensidade?: string
          mensagens_hoje?: number
          nome?: string | null
          numero_destino?: string | null
          proximo_envio_em?: string | null
          status?: string
          tipo_mensagem?: string
          total_enviadas?: number
          ultimo_envio_em?: string | null
          ultimo_erro?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      campanha_cron_runs: {
        Row: {
          campanhas_consideradas: number
          campanhas_iniciadas: number
          concluidas: number
          created_at: string
          detalhes: NonNullable<Json>
          duration_ms: number | null
          error_message: string | null
          erros: number
          finished_at: string | null
          id: string
          leads_selecionados: number
          mensagens_enviadas: number
          ok: boolean
          pulados: number
          started_at: string
        }
        ComputedFields: never
        Insert: {
          campanhas_consideradas?: number
          campanhas_iniciadas?: number
          concluidas?: number
          created_at?: string
          detalhes?: NonNullable<Json>
          duration_ms?: number | null
          error_message?: string | null
          erros?: number
          finished_at?: string | null
          id?: string
          leads_selecionados?: number
          mensagens_enviadas?: number
          ok?: boolean
          pulados?: number
          started_at?: string
        }
        Update: {
          campanhas_consideradas?: number
          campanhas_iniciadas?: number
          concluidas?: number
          created_at?: string
          detalhes?: NonNullable<Json>
          duration_ms?: number | null
          error_message?: string | null
          erros?: number
          finished_at?: string | null
          id?: string
          leads_selecionados?: number
          mensagens_enviadas?: number
          ok?: boolean
          pulados?: number
          started_at?: string
        }
        Relationships: []
      }
      campanha_dispatch_logs: {
        Row: {
          attempt: number | null
          campanha_id: string | null
          campanha_nome: string | null
          created_at: string
          duration_ms: number | null
          error_message: string | null
          finished_at: string | null
          http_status: number | null
          id: string
          lead_id: string | null
          lead_nome: string | null
          numero: string | null
          started_at: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt?: number | null
          campanha_id?: string | null
          campanha_nome?: string | null
          created_at?: string
          duration_ms?: number | null
          error_message?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: string
          lead_id?: string | null
          lead_nome?: string | null
          numero?: string | null
          started_at?: string
          status: string
          user_id: string
        }
        Update: {
          attempt?: number | null
          campanha_id?: string | null
          campanha_nome?: string | null
          created_at?: string
          duration_ms?: number | null
          error_message?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: string
          lead_id?: string | null
          lead_nome?: string | null
          numero?: string | null
          started_at?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campanha_dispatch_logs_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campanha_dispatch_logs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      campanhas: {
        Row: {
          agendamento: string | null
          created_at: string
          filtros: NonNullable<Json>
          id: string
          intervalo_segundos: number
          items: NonNullable<Json>
          last_sent_at: string | null
          limite_por_hora: number
          mensagem: string
          mensagem_override: string | null
          nome: string
          segmento_alvo: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["campanha_status"]
          template_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agendamento?: string | null
          created_at?: string
          filtros?: NonNullable<Json>
          id?: string
          intervalo_segundos?: number
          items?: NonNullable<Json>
          last_sent_at?: string | null
          limite_por_hora?: number
          mensagem: string
          mensagem_override?: string | null
          nome: string
          segmento_alvo?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["campanha_status"]
          template_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agendamento?: string | null
          created_at?: string
          filtros?: NonNullable<Json>
          id?: string
          intervalo_segundos?: number
          items?: NonNullable<Json>
          last_sent_at?: string | null
          limite_por_hora?: number
          mensagem?: string
          mensagem_override?: string | null
          nome?: string
          segmento_alvo?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["campanha_status"]
          template_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      empresa_membros: {
        Row: {
          adicionado_por: string | null
          ativo: boolean
          cargo_rotulo: string | null
          created_at: string
          empresa_id: string
          id: string
          papel: Database["public"]["Enums"]["empresa_papel"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          adicionado_por?: string | null
          ativo?: boolean
          cargo_rotulo?: string | null
          created_at?: string
          empresa_id: string
          id?: string
          papel?: Database["public"]["Enums"]["empresa_papel"]
          updated_at?: string
          user_id: string
        }
        Update: {
          adicionado_por?: string | null
          ativo?: boolean
          cargo_rotulo?: string | null
          created_at?: string
          empresa_id?: string
          id?: string
          papel?: Database["public"]["Enums"]["empresa_papel"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "empresa_membros_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      empresas: {
        Row: {
          ativa: boolean
          created_at: string
          id: string
          nome: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativa?: boolean
          created_at?: string
          id?: string
          nome: string
          slug: string
          updated_at?: string
        }
        Update: {
          ativa?: boolean
          created_at?: string
          id?: string
          nome?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      envios_manuais_fila: {
        Row: {
          agendado_para: string
          campanha_id: string | null
          created_at: string
          enviado_em: string | null
          id: string
          lead_id: string | null
          numero: string
          status: string
          step: number | null
          tentativas: number
          texto: string
          uazapi_message_id: string | null
          ultimo_erro: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agendado_para?: string
          campanha_id?: string | null
          created_at?: string
          enviado_em?: string | null
          id?: string
          lead_id?: string | null
          numero: string
          status?: string
          step?: number | null
          tentativas?: number
          texto: string
          uazapi_message_id?: string | null
          ultimo_erro?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agendado_para?: string
          campanha_id?: string | null
          created_at?: string
          enviado_em?: string | null
          id?: string
          lead_id?: string | null
          numero?: string
          status?: string
          step?: number | null
          tentativas?: number
          texto?: string
          uazapi_message_id?: string | null
          ultimo_erro?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      feedbacks: {
        Row: {
          categoria: string
          created_at: string
          id: string
          imagem_path: string | null
          mensagem: string
          resolvido: boolean
          resolvido_em: string | null
          respondido_em: string | null
          respondido_por: string | null
          resposta: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          categoria?: string
          created_at?: string
          id?: string
          imagem_path?: string | null
          mensagem: string
          resolvido?: boolean
          resolvido_em?: string | null
          respondido_em?: string | null
          respondido_por?: string | null
          resposta?: string | null
          user_id: string
        }
        Update: {
          categoria?: string
          created_at?: string
          id?: string
          imagem_path?: string | null
          mensagem?: string
          resolvido?: boolean
          resolvido_em?: string | null
          respondido_em?: string | null
          respondido_por?: string | null
          resposta?: string | null
          user_id?: string
        }
        Relationships: []
      }
      followups: {
        Row: {
          ativo: boolean
          campanha_id: string
          created_at: string
          dias_espera: number
          id: string
          mensagem: string
          numero: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          campanha_id: string
          created_at?: string
          dias_espera?: number
          id?: string
          mensagem: string
          numero: number
        }
        Update: {
          ativo?: boolean
          campanha_id?: string
          created_at?: string
          dias_espera?: number
          id?: string
          mensagem?: string
          numero?: number
        }
        Relationships: [
          {
            foreignKeyName: "followups_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "campanhas"
            referencedColumns: ["id"]
          },
        ]
      }
      funnel_events: {
        Row: {
          created_at: string
          event_name: string
          id: string
          plan_id: string | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_name: string
          id?: string
          plan_id?: string | null
          source?: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_name?: string
          id?: string
          plan_id?: string | null
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      ia_anexos: {
        Row: {
          ativo: boolean
          categoria: string
          created_at: string
          id: string
          mime_type: string
          nome: string
          storage_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          categoria: string
          created_at?: string
          id?: string
          mime_type: string
          nome: string
          storage_path: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          categoria?: string
          created_at?: string
          id?: string
          mime_type?: string
          nome?: string
          storage_path?: string
          user_id?: string
        }
        Relationships: []
      }
      ia_config: {
        Row: {
          ativa: boolean
          cargo: string
          created_at: string
          destinos_escalonamento: NonNullable<Json>
          diferenciais: string
          horario_fim: string
          horario_inicio: string
          horario_modo: string
          mensagem_boas_vindas: string
          mensagens_mes_count: number
          mensagens_mes_reset: string
          mensagens_para_escalar: number
          nome_agencia: string
          nome_agente: string
          numeros_ignorados: string[]
          objetivos: NonNullable<Json>
          restricoes: string
          servicos: string
          telefone_alerta: string | null
          tom: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativa?: boolean
          cargo?: string
          created_at?: string
          destinos_escalonamento?: NonNullable<Json>
          diferenciais?: string
          horario_fim?: string
          horario_inicio?: string
          horario_modo?: string
          mensagem_boas_vindas?: string
          mensagens_mes_count?: number
          mensagens_mes_reset?: string
          mensagens_para_escalar?: number
          nome_agencia?: string
          nome_agente?: string
          numeros_ignorados?: string[]
          objetivos?: NonNullable<Json>
          restricoes?: string
          servicos?: string
          telefone_alerta?: string | null
          tom?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ativa?: boolean
          cargo?: string
          created_at?: string
          destinos_escalonamento?: NonNullable<Json>
          diferenciais?: string
          horario_fim?: string
          horario_inicio?: string
          horario_modo?: string
          mensagem_boas_vindas?: string
          mensagens_mes_count?: number
          mensagens_mes_reset?: string
          mensagens_para_escalar?: number
          nome_agencia?: string
          nome_agente?: string
          numeros_ignorados?: string[]
          objetivos?: NonNullable<Json>
          restricoes?: string
          servicos?: string
          telefone_alerta?: string | null
          tom?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ia_conversas: {
        Row: {
          created_at: string
          debounce_buffer: NonNullable<Json>
          debounce_primeira_em: string | null
          debounce_processando_desde: string | null
          debounce_ultima_atividade_em: string | null
          demo_enviada_em: string | null
          ia_ativa: boolean
          id: string
          lead_id: string
          mensagens: NonNullable<Json>
          status: string
          uazapi_instancia_id: string | null
          ultima_em: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          debounce_buffer?: NonNullable<Json>
          debounce_primeira_em?: string | null
          debounce_processando_desde?: string | null
          debounce_ultima_atividade_em?: string | null
          demo_enviada_em?: string | null
          ia_ativa?: boolean
          id?: string
          lead_id: string
          mensagens?: NonNullable<Json>
          status?: string
          uazapi_instancia_id?: string | null
          ultima_em?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          debounce_buffer?: NonNullable<Json>
          debounce_primeira_em?: string | null
          debounce_processando_desde?: string | null
          debounce_ultima_atividade_em?: string | null
          demo_enviada_em?: string | null
          ia_ativa?: boolean
          id?: string
          lead_id?: string
          mensagens?: NonNullable<Json>
          status?: string
          uazapi_instancia_id?: string | null
          ultima_em?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ia_conversas_uazapi_instancia_id_fkey"
            columns: ["uazapi_instancia_id"]
            isOneToOne: false
            referencedRelation: "uazapi_instancias"
            referencedColumns: ["id"]
          },
        ]
      }
      ia_escalonamentos: {
        Row: {
          alerta_erro: string | null
          alerta_status: string | null
          conversa_id: string
          created_at: string
          destino: string | null
          id: string
          lead_id: string
          lida: boolean
          motivo: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerta_erro?: string | null
          alerta_status?: string | null
          conversa_id: string
          created_at?: string
          destino?: string | null
          id?: string
          lead_id: string
          lida?: boolean
          motivo: string
          user_id: string
        }
        Update: {
          alerta_erro?: string | null
          alerta_status?: string | null
          conversa_id?: string
          created_at?: string
          destino?: string | null
          id?: string
          lead_id?: string
          lida?: boolean
          motivo?: string
          user_id?: string
        }
        Relationships: []
      }
      ia_qas: {
        Row: {
          created_at: string
          id: string
          pergunta: string
          resposta: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          pergunta: string
          resposta: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          pergunta?: string
          resposta?: string
          user_id?: string
        }
        Relationships: []
      }
      ia_webhook_eventos: {
        Row: {
          created_at: string
          event_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          event_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      leads: {
        Row: {
          avaliacao: number | null
          categoria: string | null
          cidade: string | null
          created_at: string
          endereco: string | null
          estado: string | null
          follow_up_at: string | null
          history: NonNullable<Json>
          horario_funcionamento: string | null
          id: string
          lead_external_id: string | null
          link_maps: string | null
          nicho: string | null
          nome_empresa: string
          notes: string
          observacoes: string | null
          score: number
          segmento: string | null
          sequence_state: Json | null
          site_url: string | null
          status: string
          telefone: string | null
          tem_site: boolean | null
          tem_whatsapp: boolean | null
          tipo_site: string | null
          tipo_telefone: string | null
          total_avaliacoes: number | null
          updated_at: string
          user_id: string
          valor_fechado: number | null
          whatsapp: string | null
          whatsapp_verificado_em: string | null
        }
        ComputedFields: never
        Insert: {
          avaliacao?: number | null
          categoria?: string | null
          cidade?: string | null
          created_at?: string
          endereco?: string | null
          estado?: string | null
          follow_up_at?: string | null
          history?: NonNullable<Json>
          horario_funcionamento?: string | null
          id?: string
          lead_external_id?: string | null
          link_maps?: string | null
          nicho?: string | null
          nome_empresa: string
          notes?: string
          observacoes?: string | null
          score?: number
          segmento?: string | null
          sequence_state?: Json | null
          site_url?: string | null
          status?: string
          telefone?: string | null
          tem_site?: boolean | null
          tem_whatsapp?: boolean | null
          tipo_site?: string | null
          tipo_telefone?: string | null
          total_avaliacoes?: number | null
          updated_at?: string
          user_id: string
          valor_fechado?: number | null
          whatsapp?: string | null
          whatsapp_verificado_em?: string | null
        }
        Update: {
          avaliacao?: number | null
          categoria?: string | null
          cidade?: string | null
          created_at?: string
          endereco?: string | null
          estado?: string | null
          follow_up_at?: string | null
          history?: NonNullable<Json>
          horario_funcionamento?: string | null
          id?: string
          lead_external_id?: string | null
          link_maps?: string | null
          nicho?: string | null
          nome_empresa?: string
          notes?: string
          observacoes?: string | null
          score?: number
          segmento?: string | null
          sequence_state?: Json | null
          site_url?: string | null
          status?: string
          telefone?: string | null
          tem_site?: boolean | null
          tem_whatsapp?: boolean | null
          tipo_site?: string | null
          tipo_telefone?: string | null
          total_avaliacoes?: number | null
          updated_at?: string
          user_id?: string
          valor_fechado?: number | null
          whatsapp?: string | null
          whatsapp_verificado_em?: string | null
        }
        Relationships: []
      }
      leads_status_audit: {
        Row: {
          created_at: string
          detalhes: Json | null
          id: string
          lead_id: string
          origem: string
          status_anterior: string | null
          status_novo: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detalhes?: Json | null
          id?: string
          lead_id: string
          origem: string
          status_anterior?: string | null
          status_novo: string
          user_id: string
        }
        Update: {
          created_at?: string
          detalhes?: Json | null
          id?: string
          lead_id?: string
          origem?: string
          status_anterior?: string | null
          status_novo?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_status_audit_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      login_lockouts: {
        Row: {
          created_at: string
          email_hash: string
          failed_count: number
          last_failed_at: string
          locked_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_hash: string
          failed_count?: number
          last_failed_at?: string
          locked_until?: string | null
        }
        Update: {
          created_at?: string
          email_hash?: string
          failed_count?: number
          last_failed_at?: string
          locked_until?: string | null
        }
        Relationships: []
      }
      mensagens_enviadas: {
        Row: {
          campanha_id: string | null
          chip_id: string | null
          enviado_em: string
          id: string
          idempotency_key: string | null
          lead_id: string | null
          respondeu: boolean | null
          respondido_em: string | null
          resposta: string | null
          status: string
          step: number | null
          texto: string
          uazapi_message_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          campanha_id?: string | null
          chip_id?: string | null
          enviado_em?: string
          id?: string
          idempotency_key?: string | null
          lead_id?: string | null
          respondeu?: boolean | null
          respondido_em?: string | null
          resposta?: string | null
          status?: string
          step?: number | null
          texto: string
          uazapi_message_id?: string | null
          user_id: string
        }
        Update: {
          campanha_id?: string | null
          chip_id?: string | null
          enviado_em?: string
          id?: string
          idempotency_key?: string | null
          lead_id?: string | null
          respondeu?: boolean | null
          respondido_em?: string | null
          resposta?: string | null
          status?: string
          step?: number | null
          texto?: string
          uazapi_message_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mensagens_enviadas_campanha_id_fkey"
            columns: ["campanha_id"]
            isOneToOne: false
            referencedRelation: "campanhas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensagens_enviadas_chip_id_fkey"
            columns: ["chip_id"]
            isOneToOne: false
            referencedRelation: "aquecimento_chips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mensagens_enviadas_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_alertas: {
        Row: {
          atendido_whatsapp_em: string | null
          config_versao: number
          created_at: string
          destino: string
          empresa_id: string
          encaminhamento: Json | null
          encaminhamento_fila_id: string | null
          erro: string | null
          estado: string
          id: string
          lead_id: string | null
          message_id: string | null
          reacao_atendimento_id: string | null
          reserva: string | null
          reservada_em: string | null
          sequencia: number
          tipo: string
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          atendido_whatsapp_em?: string | null
          config_versao: number
          created_at?: string
          destino: string
          empresa_id: string
          encaminhamento?: Json | null
          encaminhamento_fila_id?: string | null
          erro?: string | null
          estado?: string
          id?: string
          lead_id?: string | null
          message_id?: string | null
          reacao_atendimento_id?: string | null
          reserva?: string | null
          reservada_em?: string | null
          sequencia?: number
          tipo: string
          vinculo_id: string
        }
        Update: {
          atendido_whatsapp_em?: string | null
          config_versao?: number
          created_at?: string
          destino?: string
          empresa_id?: string
          encaminhamento?: Json | null
          encaminhamento_fila_id?: string | null
          erro?: string | null
          estado?: string
          id?: string
          lead_id?: string | null
          message_id?: string | null
          reacao_atendimento_id?: string | null
          reserva?: string | null
          reservada_em?: string | null
          sequencia?: number
          tipo?: string
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_alertas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_alertas_encaminhamento_fila_id_fkey"
            columns: ["encaminhamento_fila_id"]
            isOneToOne: true
            referencedRelation: "mimo_agente_fila"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_alertas_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_analises: {
        Row: {
          empresa_id: string
          estado: string
          evento_id: string
          executar_em: string
          lead_id: string
          reserva: string | null
          reservada_em: string | null
          sequencia: number
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          estado?: string
          evento_id: string
          executar_em: string
          lead_id: string
          reserva?: string | null
          reservada_em?: string | null
          sequencia?: number
        }
        Update: {
          empresa_id?: string
          estado?: string
          evento_id?: string
          executar_em?: string
          lead_id?: string
          reserva?: string | null
          reservada_em?: string | null
          sequencia?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_analises_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_analises_evento_id_fkey"
            columns: ["evento_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_analises_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_aprendizado: {
        Row: {
          ator_id: string
          config_revisao: number | null
          created_at: string
          empresa_id: string
          estatisticas: NonNullable<Json>
          id: string
          origem_eventos: string[]
          perfil: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          config_revisao?: number | null
          created_at?: string
          empresa_id: string
          estatisticas: NonNullable<Json>
          id?: string
          origem_eventos?: string[]
          perfil: NonNullable<Json>
        }
        Update: {
          ator_id?: string
          config_revisao?: number | null
          created_at?: string
          empresa_id?: string
          estatisticas?: NonNullable<Json>
          id?: string
          origem_eventos?: string[]
          perfil?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_aprendizado_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_auditoria_itens: {
        Row: {
          auditoria_id: string
          avaliacao: string
          conversa_id: string
          created_at: string
          empresa_id: string
          estado: string
          etapa: string | null
          motivo: string
          motivo_conversa: string
          oportunidade: string | null
          proxima_acao: string
          sem_modelo_por: string
          sinais: string[]
          ultima_mensagem_em: string | null
        }
        ComputedFields: never
        Insert: {
          auditoria_id: string
          avaliacao: string
          conversa_id: string
          created_at?: string
          empresa_id: string
          estado: string
          etapa?: string | null
          motivo?: string
          motivo_conversa?: string
          oportunidade?: string | null
          proxima_acao?: string
          sem_modelo_por?: string
          sinais?: string[]
          ultima_mensagem_em?: string | null
        }
        Update: {
          auditoria_id?: string
          avaliacao?: string
          conversa_id?: string
          created_at?: string
          empresa_id?: string
          estado?: string
          etapa?: string | null
          motivo?: string
          motivo_conversa?: string
          oportunidade?: string | null
          proxima_acao?: string
          sem_modelo_por?: string
          sinais?: string[]
          ultima_mensagem_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_auditoria_itens_auditoria_id_empresa_id_fkey"
            columns: ["auditoria_id", "empresa_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_auditorias"
            referencedColumns: ["id", "empresa_id"]
          },
          {
            foreignKeyName: "mimo_agente_auditoria_itens_conversa_id_fkey"
            columns: ["conversa_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_conversas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_auditorias: {
        Row: {
          ator_id: string
          auditadas: number
          candidatas: number
          created_at: string
          empresa_id: string
          id: string
          periodo_fim: string
          periodo_inicio: string
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          auditadas: number
          candidatas: number
          created_at?: string
          empresa_id: string
          id?: string
          periodo_fim: string
          periodo_inicio: string
        }
        Update: {
          ator_id?: string
          auditadas?: number
          candidatas?: number
          created_at?: string
          empresa_id?: string
          id?: string
          periodo_fim?: string
          periodo_inicio?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_auditorias_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_config: {
        Row: {
          atualizado_em: string
          atualizado_por: string
          empresa_id: string
          followups_painel_desde: string
          inicio_em: string | null
          modo: string
          publicada: number | null
          rascunho: NonNullable<Json>
          revisao: number
          testada: number | null
          vinculo_id: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por: string
          empresa_id: string
          followups_painel_desde?: string
          inicio_em?: string | null
          modo?: string
          publicada?: number | null
          rascunho?: NonNullable<Json>
          revisao?: number
          testada?: number | null
          vinculo_id?: string | null
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string
          empresa_id?: string
          followups_painel_desde?: string
          inicio_em?: string | null
          modo?: string
          publicada?: number | null
          rascunho?: NonNullable<Json>
          revisao?: number
          testada?: number | null
          vinculo_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_config_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_contatos: {
        Row: {
          empresa_id: string
          primeira_direcao: string
          primeiro_contato_em: string
          primeiro_message_id: string
          telefone: string
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          primeira_direcao: string
          primeiro_contato_em: string
          primeiro_message_id: string
          telefone: string
        }
        Update: {
          empresa_id?: string
          primeira_direcao?: string
          primeiro_contato_em?: string
          primeiro_message_id?: string
          telefone?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_contatos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_conversas: {
        Row: {
          created_at: string
          dados: NonNullable<Json>
          empresa_id: string
          estado: string
          followup_bloqueado: boolean
          id: string
          lead_id: string | null
          motivo: string
          piloto: boolean
          resumo: string
          revisao_humana: string
          sequencia: number
          telefone: string
          ultimo_evento: string | null
          updated_at: string
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dados?: NonNullable<Json>
          empresa_id: string
          estado?: string
          followup_bloqueado?: boolean
          id?: string
          lead_id?: string | null
          motivo?: string
          piloto: boolean
          resumo?: string
          revisao_humana?: string
          sequencia?: number
          telefone: string
          ultimo_evento?: string | null
          updated_at?: string
          vinculo_id: string
        }
        Update: {
          created_at?: string
          dados?: NonNullable<Json>
          empresa_id?: string
          estado?: string
          followup_bloqueado?: boolean
          id?: string
          lead_id?: string | null
          motivo?: string
          piloto?: boolean
          resumo?: string
          revisao_humana?: string
          sequencia?: number
          telefone?: string
          ultimo_evento?: string | null
          updated_at?: string
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_conversas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_conversas_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_conversas_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_fila: {
        Row: {
          conversa_id: string
          empresa_id: string
          estado: string
          executar_em: string
          geracoes: number
          id: string
          inicio_em: string
          latencia_ms: number | null
          message_id: string | null
          motivo: string
          reserva: string | null
          reservada_em: string | null
          resposta: string | null
          resultado: Json | null
          sequencia: number
          solicitacao: string | null
          solicitado_por: string | null
          updated_at: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          conversa_id: string
          empresa_id: string
          estado?: string
          executar_em: string
          geracoes?: number
          id?: string
          inicio_em?: string
          latencia_ms?: number | null
          message_id?: string | null
          motivo?: string
          reserva?: string | null
          reservada_em?: string | null
          resposta?: string | null
          resultado?: Json | null
          sequencia: number
          solicitacao?: string | null
          solicitado_por?: string | null
          updated_at?: string
          versao: number
        }
        Update: {
          conversa_id?: string
          empresa_id?: string
          estado?: string
          executar_em?: string
          geracoes?: number
          id?: string
          inicio_em?: string
          latencia_ms?: number | null
          message_id?: string | null
          motivo?: string
          reserva?: string | null
          reservada_em?: string | null
          resposta?: string | null
          resultado?: Json | null
          sequencia?: number
          solicitacao?: string | null
          solicitado_por?: string | null
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_fila_conversa_id_fkey"
            columns: ["conversa_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_conversas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_fila_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_followup_config: {
        Row: {
          ativo: boolean
          desfecho_desde: string
          empresa_id: string
          inicio_em: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          desfecho_desde?: string
          empresa_id: string
          inicio_em?: string
        }
        Update: {
          ativo?: boolean
          desfecho_desde?: string
          empresa_id?: string
          inicio_em?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_followup_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_followup_envios: {
        Row: {
          conversa_id: string
          created_at: string
          duas_etapas: boolean
          empresa_id: string
          entrada_id: string | null
          etapa: number
          fila_id: string
          id: string
          origem_id: string
          silencio_em: string | null
        }
        ComputedFields: never
        Insert: {
          conversa_id: string
          created_at?: string
          duas_etapas?: boolean
          empresa_id: string
          entrada_id?: string | null
          etapa?: number
          fila_id: string
          id?: string
          origem_id: string
          silencio_em?: string | null
        }
        Update: {
          conversa_id?: string
          created_at?: string
          duas_etapas?: boolean
          empresa_id?: string
          entrada_id?: string | null
          etapa?: number
          fila_id?: string
          id?: string
          origem_id?: string
          silencio_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_followup_envios_conversa_id_fkey"
            columns: ["conversa_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_conversas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_followup_envios_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_followup_envios_entrada_id_fkey"
            columns: ["entrada_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_eventos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_followup_envios_fila_id_fkey"
            columns: ["fila_id"]
            isOneToOne: true
            referencedRelation: "mimo_agente_fila"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_followup_envios_origem_id_fkey"
            columns: ["origem_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_fila"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_historico: {
        Row: {
          acao: string
          ator_id: string | null
          conversa_id: string | null
          created_at: string
          dados: NonNullable<Json>
          empresa_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          ator_id?: string | null
          conversa_id?: string | null
          created_at?: string
          dados?: NonNullable<Json>
          empresa_id: string
          id?: string
        }
        Update: {
          acao?: string
          ator_id?: string | null
          conversa_id?: string | null
          created_at?: string
          dados?: NonNullable<Json>
          empresa_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_historico_conversa_id_fkey"
            columns: ["conversa_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_conversas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_materiais: {
        Row: {
          ativo: boolean
          ator_id: string
          created_at: string
          empresa_id: string
          id: string
          mime: string
          nome: string
          path: string
          tipo: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          ator_id: string
          created_at?: string
          empresa_id: string
          id: string
          mime: string
          nome: string
          path: string
          tipo: string
        }
        Update: {
          ativo?: boolean
          ator_id?: string
          created_at?: string
          empresa_id?: string
          id?: string
          mime?: string
          nome?: string
          path?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_materiais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_observacao_config: {
        Row: {
          ativo: boolean
          atualizado_em: string
          atualizado_por: string
          destino: string
          empresa_id: string
          grupo_erro: string | null
          grupo_jid: string | null
          grupo_nome: string | null
          grupo_status: string | null
          inicio_em: string
          versao: number
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          atualizado_por: string
          destino: string
          empresa_id: string
          grupo_erro?: string | null
          grupo_jid?: string | null
          grupo_nome?: string | null
          grupo_status?: string | null
          inicio_em?: string
          versao?: number
          vinculo_id: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          atualizado_por?: string
          destino?: string
          empresa_id?: string
          grupo_erro?: string | null
          grupo_jid?: string | null
          grupo_nome?: string | null
          grupo_status?: string | null
          inicio_em?: string
          versao?: number
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_observacao_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_observacao_config_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_piloto_eventos: {
        Row: {
          contato_em: string
          conversa_id: string
          created_at: string
          direcao: string
          empresa_id: string
          id: string
          message_id: string
          texto: string
        }
        ComputedFields: never
        Insert: {
          contato_em: string
          conversa_id: string
          created_at?: string
          direcao: string
          empresa_id: string
          id?: string
          message_id: string
          texto: string
        }
        Update: {
          contato_em?: string
          conversa_id?: string
          created_at?: string
          direcao?: string
          empresa_id?: string
          id?: string
          message_id?: string
          texto?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_piloto_eventos_conversa_id_fkey"
            columns: ["conversa_id"]
            isOneToOne: false
            referencedRelation: "mimo_agente_conversas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_piloto_eventos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_sinais: {
        Row: {
          empresa_id: string
          evento_id: string
          evidencias: NonNullable<Json>
          lead_id: string
          motivos: NonNullable<Json>
          quente: boolean
          sequencia: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          evento_id: string
          evidencias: NonNullable<Json>
          lead_id: string
          motivos: NonNullable<Json>
          quente: boolean
          sequencia: number
          updated_at?: string
        }
        Update: {
          empresa_id?: string
          evento_id?: string
          evidencias?: NonNullable<Json>
          lead_id?: string
          motivos?: NonNullable<Json>
          quente?: boolean
          sequencia?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_sinais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_agente_sinais_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_telefones_excluidos: {
        Row: {
          cadastrado_em: string
          empresa_id: string
          telefone: string
        }
        ComputedFields: never
        Insert: {
          cadastrado_em?: string
          empresa_id: string
          telefone: string
        }
        Update: {
          cadastrado_em?: string
          empresa_id?: string
          telefone?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_telefones_excluidos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_agente_versoes: {
        Row: {
          ator_id: string
          config: NonNullable<Json>
          created_at: string
          empresa_id: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          config: NonNullable<Json>
          created_at?: string
          empresa_id: string
          versao: number
        }
        Update: {
          ator_id?: string
          config?: NonNullable<Json>
          created_at?: string
          empresa_id?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_agente_versoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_analises_credito: {
        Row: {
          arquivo_mime: string
          arquivo_nome: string
          arquivo_path: string
          arquivo_tamanho: number
          cliente_nome: string
          documento: string
          empresa_id: string
          etapas: Json | null
          id: string
          observacao: string | null
          registrado_em: string
          registrado_por: string
          registrado_por_nome: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          arquivo_mime: string
          arquivo_nome: string
          arquivo_path: string
          arquivo_tamanho: number
          cliente_nome: string
          documento: string
          empresa_id: string
          etapas?: Json | null
          id: string
          observacao?: string | null
          registrado_em?: string
          registrado_por: string
          registrado_por_nome: string
          versao?: number
        }
        Update: {
          arquivo_mime?: string
          arquivo_nome?: string
          arquivo_path?: string
          arquivo_tamanho?: number
          cliente_nome?: string
          documento?: string
          empresa_id?: string
          etapas?: Json | null
          id?: string
          observacao?: string | null
          registrado_em?: string
          registrado_por?: string
          registrado_por_nome?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_analises_credito_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_analises_credito_eventos: {
        Row: {
          analise_id: string
          ator_id: string
          ator_nome: string
          ator_papel: string
          condicao: string | null
          criado_em: string
          decisao: string | null
          empresa_id: string
          etapa: number | null
          etapa_resultado: string | null
          id: number
          limite_centavos: number | null
          motivo: string | null
          tipo: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          analise_id: string
          ator_id: string
          ator_nome: string
          ator_papel: string
          condicao?: string | null
          criado_em?: string
          decisao?: string | null
          empresa_id: string
          etapa?: number | null
          etapa_resultado?: string | null
          id?: never
          limite_centavos?: number | null
          motivo?: string | null
          tipo: string
          versao: number
        }
        Update: {
          analise_id?: string
          ator_id?: string
          ator_nome?: string
          ator_papel?: string
          condicao?: string | null
          criado_em?: string
          decisao?: string | null
          empresa_id?: string
          etapa?: number | null
          etapa_resultado?: string | null
          id?: never
          limite_centavos?: number | null
          motivo?: string | null
          tipo?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_analises_credito_eventos_analise_id_fkey"
            columns: ["analise_id"]
            isOneToOne: false
            referencedRelation: "mimo_analises_credito"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_analises_credito_eventos_analise_id_fkey"
            columns: ["analise_id"]
            isOneToOne: false
            referencedRelation: "mimo_analises_credito_situacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_analises_credito_eventos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_auditoria_admin: {
        Row: {
          acao: string
          alvo_lead_id: string | null
          alvo_user_id: string | null
          autor_id: string | null
          contexto: NonNullable<Json>
          created_at: string
          empresa_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          alvo_lead_id?: string | null
          alvo_user_id?: string | null
          autor_id?: string | null
          contexto?: NonNullable<Json>
          created_at?: string
          empresa_id: string
          id?: string
        }
        Update: {
          acao?: string
          alvo_lead_id?: string | null
          alvo_user_id?: string | null
          autor_id?: string | null
          contexto?: NonNullable<Json>
          created_at?: string
          empresa_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_auditoria_admin_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_campanha_desenhos: {
        Row: {
          created_at: string
          empresa_id: string
          hash_arquivo: string
          id: string
          instagram: string
          ip_hash: string
          mime: string
          recebido_em: string | null
          tamanho: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          empresa_id: string
          hash_arquivo: string
          id: string
          instagram: string
          ip_hash: string
          mime: string
          recebido_em?: string | null
          tamanho: number
        }
        Update: {
          created_at?: string
          empresa_id?: string
          hash_arquivo?: string
          id?: string
          instagram?: string
          ip_hash?: string
          mime?: string
          recebido_em?: string | null
          tamanho?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_campanha_desenhos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_campanhas_codigos: {
        Row: {
          ativo: boolean
          atualizado_por: string
          codigo: string
          created_at: string
          criado_por: string
          descricao: string
          empresa_id: string
          id: string
          nome: string
          updated_at: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_por: string
          codigo: string
          created_at?: string
          criado_por: string
          descricao?: string
          empresa_id: string
          id?: string
          nome: string
          updated_at?: string
          versao?: number
        }
        Update: {
          ativo?: boolean
          atualizado_por?: string
          codigo?: string
          created_at?: string
          criado_por?: string
          descricao?: string
          empresa_id?: string
          id?: string
          nome?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_campanhas_codigos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_campanhas_codigos_historico: {
        Row: {
          acao: string
          alterado_por: string | null
          anterior: Json | null
          atual: NonNullable<Json>
          codigo_id: string
          created_at: string
          empresa_id: string
          id: number
        }
        ComputedFields: never
        Insert: {
          acao: string
          alterado_por?: string | null
          anterior?: Json | null
          atual: NonNullable<Json>
          codigo_id: string
          created_at?: string
          empresa_id: string
          id?: never
        }
        Update: {
          acao?: string
          alterado_por?: string | null
          anterior?: Json | null
          atual?: NonNullable<Json>
          codigo_id?: string
          created_at?: string
          empresa_id?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "mimo_campanhas_codigos_historico_empresa_id_codigo_id_fkey"
            columns: ["empresa_id", "codigo_id"]
            isOneToOne: false
            referencedRelation: "mimo_campanhas_codigos"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_campanhas_codigos_investimentos: {
        Row: {
          anulado_em: string | null
          anulado_por: string | null
          codigo_id: string
          competencia: string
          created_at: string
          descricao: string
          empresa_id: string
          id: string
          lancado_por: string
          motivo_anulacao: string
          valor_centavos: number
        }
        ComputedFields: never
        Insert: {
          anulado_em?: string | null
          anulado_por?: string | null
          codigo_id: string
          competencia: string
          created_at?: string
          descricao: string
          empresa_id: string
          id?: string
          lancado_por: string
          motivo_anulacao?: string
          valor_centavos: number
        }
        Update: {
          anulado_em?: string | null
          anulado_por?: string | null
          codigo_id?: string
          competencia?: string
          created_at?: string
          descricao?: string
          empresa_id?: string
          id?: string
          lancado_por?: string
          motivo_anulacao?: string
          valor_centavos?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_campanhas_codigos_investimentos_empresa_id_codigo_id_fkey"
            columns: ["empresa_id", "codigo_id"]
            isOneToOne: false
            referencedRelation: "mimo_campanhas_codigos"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_campanhas_codigos_meta: {
        Row: {
          campanha_id: string
          codigo_id: string
          created_at: string
          criado_por: string
          empresa_id: string
        }
        ComputedFields: never
        Insert: {
          campanha_id: string
          codigo_id: string
          created_at?: string
          criado_por: string
          empresa_id: string
        }
        Update: {
          campanha_id?: string
          codigo_id?: string
          created_at?: string
          criado_por?: string
          empresa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_campanhas_codigos_meta_empresa_id_codigo_id_fkey"
            columns: ["empresa_id", "codigo_id"]
            isOneToOne: false
            referencedRelation: "mimo_campanhas_codigos"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_campanhas_comerciais: {
        Row: {
          condicoes: string
          created_at: string
          created_by: string
          empresa_id: string
          fim: string
          id: string
          imagens: NonNullable<Json>
          inicio: string
          nome: string
          produtos: string
          status: string
          updated_at: string
          updated_by: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          condicoes?: string
          created_at?: string
          created_by?: string
          empresa_id: string
          fim: string
          id?: string
          imagens?: NonNullable<Json>
          inicio: string
          nome: string
          produtos?: string
          status?: string
          updated_at?: string
          updated_by?: string
          versao?: number
        }
        Update: {
          condicoes?: string
          created_at?: string
          created_by?: string
          empresa_id?: string
          fim?: string
          id?: string
          imagens?: NonNullable<Json>
          inicio?: string
          nome?: string
          produtos?: string
          status?: string
          updated_at?: string
          updated_by?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_campanhas_comerciais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_atividades: {
        Row: {
          autor_id: string
          concluida_em: string | null
          created_at: string
          descricao: string
          empresa_id: string
          id: string
          prazo: string
          resultado: string
          tipo: string
          unidade_id: string
        }
        ComputedFields: never
        Insert: {
          autor_id: string
          concluida_em?: string | null
          created_at?: string
          descricao: string
          empresa_id: string
          id?: string
          prazo: string
          resultado?: string
          tipo: string
          unidade_id: string
        }
        Update: {
          autor_id?: string
          concluida_em?: string | null
          created_at?: string
          descricao?: string
          empresa_id?: string
          id?: string
          prazo?: string
          resultado?: string
          tipo?: string
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_atividades_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_carteira_atividades_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_carteira_contato_unidades: {
        Row: {
          contato_id: string
          empresa_id: string
          papel: string
          unidade_id: string
        }
        ComputedFields: never
        Insert: {
          contato_id: string
          empresa_id: string
          papel: string
          unidade_id: string
        }
        Update: {
          contato_id?: string
          empresa_id?: string
          papel?: string
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_contato_unidades_empresa_id_contato_id_fkey"
            columns: ["empresa_id", "contato_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_contatos"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_carteira_contato_unidades_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_carteira_contato_unidades_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_carteira_contatos: {
        Row: {
          email: string
          empresa_id: string
          id: string
          nome: string
          telefone: string
          updated_at: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          email?: string
          empresa_id: string
          id?: string
          nome?: string
          telefone?: string
          updated_at?: string
          whatsapp?: string
        }
        Update: {
          email?: string
          empresa_id?: string
          id?: string
          nome?: string
          telefone?: string
          updated_at?: string
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_contatos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_historico: {
        Row: {
          acao: string
          antes: Json | null
          ator_id: string
          created_at: string
          depois: Json | null
          empresa_id: string
          id: string
          unidade_id: string
        }
        ComputedFields: never
        Insert: {
          acao?: string
          antes?: Json | null
          ator_id: string
          created_at?: string
          depois?: Json | null
          empresa_id: string
          id?: string
          unidade_id: string
        }
        Update: {
          acao?: string
          antes?: Json | null
          ator_id?: string
          created_at?: string
          depois?: Json | null
          empresa_id?: string
          id?: string
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_historico_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_carteira_historico_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_carteira_importacao_linhas: {
        Row: {
          importacao_id: string
          linha: number
          payload: NonNullable<Json>
          resultado: string
          unidade_id: string | null
        }
        ComputedFields: never
        Insert: {
          importacao_id: string
          linha: number
          payload: NonNullable<Json>
          resultado: string
          unidade_id?: string | null
        }
        Update: {
          importacao_id?: string
          linha?: number
          payload?: NonNullable<Json>
          resultado?: string
          unidade_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_importacao_linhas_importacao_id_fkey"
            columns: ["importacao_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_importacoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_carteira_importacao_linhas_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_carteira_importacao_linhas_unidade_id_fkey"
            columns: ["unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_importacoes: {
        Row: {
          autor_id: string
          concluida_em: string | null
          created_at: string
          criados: number
          empresa_id: string
          hash: string
          id: string
          ignorados: number
          plano_hash: string
          processados: number
          total: number
        }
        ComputedFields: never
        Insert: {
          autor_id: string
          concluida_em?: string | null
          created_at?: string
          criados?: number
          empresa_id: string
          hash: string
          id?: string
          ignorados?: number
          plano_hash: string
          processados?: number
          total: number
        }
        Update: {
          autor_id?: string
          concluida_em?: string | null
          created_at?: string
          criados?: number
          empresa_id?: string
          hash?: string
          id?: string
          ignorados?: number
          plano_hash?: string
          processados?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_importacoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_negociacao_operacoes: {
        Row: {
          ator_id: string
          empresa_id: string
          lead_id: string
          operacao_id: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          empresa_id: string
          lead_id: string
          operacao_id: string
          payload: NonNullable<Json>
        }
        Update: {
          ator_id?: string
          empresa_id?: string
          lead_id?: string
          operacao_id?: string
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_negociacao_operacoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_carteira_negociacao_operacoes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_negociacoes: {
        Row: {
          created_at: string
          empresa_id: string
          lead_id: string
          unidade_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          empresa_id: string
          lead_id: string
          unidade_id: string
        }
        Update: {
          created_at?: string
          empresa_id?: string
          lead_id?: string
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_negociacoes_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_carteira_negociacoes_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_carteira_negociacoes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_unidades: {
        Row: {
          canal: string
          cidade: string
          classe: string
          cnpj: string
          created_at: string
          empresa_id: string
          grupo: string
          id: string
          instagram: string
          nome: string
          observacoes: string
          razao_social: string
          rede: string
          responsavel_id: string | null
          situacao: string
          uf: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          canal?: string
          cidade?: string
          classe?: string
          cnpj?: string
          created_at?: string
          empresa_id: string
          grupo?: string
          id?: string
          instagram?: string
          nome: string
          observacoes?: string
          razao_social?: string
          rede?: string
          responsavel_id?: string | null
          situacao?: string
          uf?: string
          updated_at?: string
        }
        Update: {
          canal?: string
          cidade?: string
          classe?: string
          cnpj?: string
          created_at?: string
          empresa_id?: string
          grupo?: string
          id?: string
          instagram?: string
          nome?: string
          observacoes?: string
          razao_social?: string
          rede?: string
          responsavel_id?: string | null
          situacao?: string
          uf?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_unidades_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_comissao_time_historico: {
        Row: {
          alterado_em: string
          alterado_por: string | null
          dados: NonNullable<Json>
          empresa_id: string
          id: number
          tipo: string
          vendedor_id: string | null
          versao: number
          vigente_desde: string
        }
        ComputedFields: never
        Insert: {
          alterado_em?: string
          alterado_por?: string | null
          dados: NonNullable<Json>
          empresa_id: string
          id?: number
          tipo: string
          vendedor_id?: string | null
          versao: number
          vigente_desde: string
        }
        Update: {
          alterado_em?: string
          alterado_por?: string | null
          dados?: NonNullable<Json>
          empresa_id?: string
          id?: number
          tipo?: string
          vendedor_id?: string | null
          versao?: number
          vigente_desde?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_comissao_time_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_comissao_time_metas: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          empresa_id: string
          meta_centavos: number | null
          vendedor_id: string
          versao: number
          vigente_desde: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          empresa_id: string
          meta_centavos?: number | null
          vendedor_id: string
          versao?: number
          vigente_desde: string
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          empresa_id?: string
          meta_centavos?: number | null
          vendedor_id?: string
          versao?: number
          vigente_desde?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_comissao_time_metas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_comissao_time_taxas: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          boleto_bps: number
          boleto_meta_bps: number
          cartao_bps: number
          cartao_meta_bps: number
          empresa_id: string
          pix_bps: number
          pix_meta_bps: number
          versao: number
          vigente_desde: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          boleto_bps: number
          boleto_meta_bps: number
          cartao_bps: number
          cartao_meta_bps: number
          empresa_id: string
          pix_bps: number
          pix_meta_bps: number
          versao?: number
          vigente_desde: string
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          boleto_bps?: number
          boleto_meta_bps?: number
          cartao_bps?: number
          cartao_meta_bps?: number
          empresa_id?: string
          pix_bps?: number
          pix_meta_bps?: number
          versao?: number
          vigente_desde?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_comissao_time_taxas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_credito_fluxo: {
        Row: {
          atualizado_em: string
          atualizado_por: string
          atualizado_por_nome: string
          empresa_id: string
          etapas: NonNullable<Json>
          versao: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por: string
          atualizado_por_nome: string
          empresa_id: string
          etapas?: NonNullable<Json>
          versao?: number
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string
          atualizado_por_nome?: string
          empresa_id?: string
          etapas?: NonNullable<Json>
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_credito_fluxo_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_email_config: {
        Row: {
          ativo: boolean
          ator_id: string
          atualizado_em: string
          empresa_id: string
          inicio_em: string | null
          loja_id: string
          piloto_ok: boolean
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          ator_id: string
          atualizado_em?: string
          empresa_id: string
          inicio_em?: string | null
          loja_id: string
          piloto_ok?: boolean
        }
        Update: {
          ativo?: boolean
          ator_id?: string
          atualizado_em?: string
          empresa_id?: string
          inicio_em?: string | null
          loja_id?: string
          piloto_ok?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "mimo_email_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_email_config_empresa_id_loja_id_fkey"
            columns: ["empresa_id", "loja_id"]
            isOneToOne: false
            referencedRelation: "mimo_nuvem_lojas"
            referencedColumns: ["empresa_id", "loja_id"]
          },
        ]
      }
      mimo_email_credenciais: {
        Row: {
          assunto_google: string
          atualizado_em: string
          atualizado_por: string
          empresa_id: string
          refresh_cifrado: string
          remetente: string
          versao: string
        }
        ComputedFields: never
        Insert: {
          assunto_google: string
          atualizado_em?: string
          atualizado_por: string
          empresa_id: string
          refresh_cifrado: string
          remetente: string
          versao?: string
        }
        Update: {
          assunto_google?: string
          atualizado_em?: string
          atualizado_por?: string
          empresa_id?: string
          refresh_cifrado?: string
          remetente?: string
          versao?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_email_credenciais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_email_fila: {
        Row: {
          checkout_id: string
          credencial_versao: string | null
          criado_em: string
          email: string
          empresa_id: string
          enviada_em: string | null
          estado: string
          etapa: number
          id: string
          loja_id: string
          message_id: string | null
          motivo: string | null
          previsto_em: string
          reserva: string | null
          reservado_em: string | null
          solicitado_em: string | null
          solicitado_por: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          checkout_id: string
          credencial_versao?: string | null
          criado_em?: string
          email: string
          empresa_id: string
          enviada_em?: string | null
          estado?: string
          etapa?: number
          id?: string
          loja_id: string
          message_id?: string | null
          motivo?: string | null
          previsto_em: string
          reserva?: string | null
          reservado_em?: string | null
          solicitado_em?: string | null
          solicitado_por?: string | null
          token_hash: string
        }
        Update: {
          checkout_id?: string
          credencial_versao?: string | null
          criado_em?: string
          email?: string
          empresa_id?: string
          enviada_em?: string | null
          estado?: string
          etapa?: number
          id?: string
          loja_id?: string
          message_id?: string | null
          motivo?: string | null
          previsto_em?: string
          reserva?: string | null
          reservado_em?: string | null
          solicitado_em?: string | null
          solicitado_por?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_email_fila_empresa_id_loja_id_checkout_id_fkey"
            columns: ["empresa_id", "loja_id", "checkout_id"]
            isOneToOne: false
            referencedRelation: "mimo_nuvem_carrinhos"
            referencedColumns: ["empresa_id", "loja_id", "checkout_id"]
          },
        ]
      }
      mimo_email_oauth_estados: {
        Row: {
          ator_id: string
          consumido_em: string | null
          criado_em: string
          empresa_id: string
          expira_em: string
          finalizado_em: string | null
          hash: string
          verificador_cifrado: string
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          consumido_em?: string | null
          criado_em?: string
          empresa_id: string
          expira_em?: string
          finalizado_em?: string | null
          hash: string
          verificador_cifrado: string
        }
        Update: {
          ator_id?: string
          consumido_em?: string | null
          criado_em?: string
          empresa_id?: string
          expira_em?: string
          finalizado_em?: string | null
          hash?: string
          verificador_cifrado?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_email_oauth_estados_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_email_supressoes: {
        Row: {
          criado_em: string
          email: string
          empresa_id: string
          motivo: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          email: string
          empresa_id: string
          motivo: string
        }
        Update: {
          criado_em?: string
          email?: string
          empresa_id?: string
          motivo?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_email_supressoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_email_testes: {
        Row: {
          ator_id: string
          credencial_versao: string
          criado_em: string
          email: string
          empresa_id: string
          estado: string
          id: string
          message_id: string | null
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          credencial_versao: string
          criado_em?: string
          email: string
          empresa_id: string
          estado: string
          id: string
          message_id?: string | null
        }
        Update: {
          ator_id?: string
          credencial_versao?: string
          criado_em?: string
          email?: string
          empresa_id?: string
          estado?: string
          id?: string
          message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_email_testes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_feedbacks: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          created_at: string
          criado_por: string
          empresa_id: string
          estado: string
          id: string
          mensagem: string
          titulo: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          created_at?: string
          criado_por?: string
          empresa_id: string
          estado?: string
          id?: string
          mensagem: string
          titulo: string
          versao?: number
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          created_at?: string
          criado_por?: string
          empresa_id?: string
          estado?: string
          id?: string
          mensagem?: string
          titulo?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_feedbacks_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_follow_aviso_config: {
        Row: {
          ativo: boolean
          confirmado_em: string
          confirmado_por: string
          empresa_id: string
          inicio_em: string | null
          membro_id: string
          numero: string
          versao: number
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          confirmado_em?: string
          confirmado_por: string
          empresa_id: string
          inicio_em?: string | null
          membro_id: string
          numero: string
          versao?: number
          vinculo_id: string
        }
        Update: {
          ativo?: boolean
          confirmado_em?: string
          confirmado_por?: string
          empresa_id?: string
          inicio_em?: string | null
          membro_id?: string
          numero?: string
          versao?: number
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_follow_aviso_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_follow_aviso_config_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_follow_aviso_fila: {
        Row: {
          config_versao: number
          created_at: string
          destinatario_id: string
          empresa_id: string
          erro: string | null
          estado: string
          executar_em: string
          follow_id: string
          follow_versao: number
          id: string
          message_id: string | null
          numero: string
          reserva: string | null
          reservada_em: string | null
          tipo: string
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          config_versao: number
          created_at?: string
          destinatario_id: string
          empresa_id: string
          erro?: string | null
          estado?: string
          executar_em: string
          follow_id: string
          follow_versao: number
          id?: string
          message_id?: string | null
          numero: string
          reserva?: string | null
          reservada_em?: string | null
          tipo?: string
          vinculo_id: string
        }
        Update: {
          config_versao?: number
          created_at?: string
          destinatario_id?: string
          empresa_id?: string
          erro?: string | null
          estado?: string
          executar_em?: string
          follow_id?: string
          follow_versao?: number
          id?: string
          message_id?: string | null
          numero?: string
          reserva?: string | null
          reservada_em?: string | null
          tipo?: string
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_follow_aviso_fila_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_follow_aviso_fila_follow_id_fkey"
            columns: ["follow_id"]
            isOneToOne: false
            referencedRelation: "mimo_lead_followups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_follow_aviso_fila_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_follow_aviso_historico: {
        Row: {
          acao: string
          ator_id: string
          created_at: string
          empresa_id: string
          id: string
          membro_id: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          acao: string
          ator_id: string
          created_at?: string
          empresa_id: string
          id?: string
          membro_id: string
          versao: number
        }
        Update: {
          acao?: string
          ator_id?: string
          created_at?: string
          empresa_id?: string
          id?: string
          membro_id?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_follow_aviso_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_frenet_remessas: {
        Row: {
          codigo: string
          empresa_id: string
          pedido_id: string
          registrado_em: string
          registrado_por: string
          servico: string
        }
        ComputedFields: never
        Insert: {
          codigo: string
          empresa_id: string
          pedido_id: string
          registrado_em?: string
          registrado_por: string
          servico: string
        }
        Update: {
          codigo?: string
          empresa_id?: string
          pedido_id?: string
          registrado_em?: string
          registrado_por?: string
          servico?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_frenet_remessas_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_pedidos_conversao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_frenet_remessas_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_frenet_remessas_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos_seguros"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_influenciadores: {
        Row: {
          aviso_versao: string
          campanha: string
          cidade: string
          consentimento: boolean
          created_at: string
          empresa_id: string
          etapa: string
          excluido_em: string | null
          excluido_por: string | null
          id: string
          nicho: string
          nome: string
          notas: string
          parceria: string
          perfil: string
          rede: string
          seguidores: number
          uf: string
          updated_at: string
          versao: number
          visualizacoes: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          aviso_versao?: string
          campanha?: string
          cidade: string
          consentimento: boolean
          created_at?: string
          empresa_id: string
          etapa?: string
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          nicho: string
          nome: string
          notas?: string
          parceria: string
          perfil: string
          rede: string
          seguidores: number
          uf: string
          updated_at?: string
          versao?: number
          visualizacoes: string
          whatsapp: string
        }
        Update: {
          aviso_versao?: string
          campanha?: string
          cidade?: string
          consentimento?: boolean
          created_at?: string
          empresa_id?: string
          etapa?: string
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          nicho?: string
          nome?: string
          notas?: string
          parceria?: string
          perfil?: string
          rede?: string
          seguidores?: number
          uf?: string
          updated_at?: string
          versao?: number
          visualizacoes?: string
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_influenciadores_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_influenciadores_historico: {
        Row: {
          acao: string
          ator_id: string | null
          created_at: string
          empresa_id: string
          etapa: string
          id: string
          influenciador_id: string
          notas: string
        }
        ComputedFields: never
        Insert: {
          acao?: string
          ator_id?: string | null
          created_at?: string
          empresa_id: string
          etapa: string
          id?: string
          influenciador_id: string
          notas: string
        }
        Update: {
          acao?: string
          ator_id?: string | null
          created_at?: string
          empresa_id?: string
          etapa?: string
          id?: string
          influenciador_id?: string
          notas?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_influenciadores_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_influenciadores_historico_influenciador_id_fkey"
            columns: ["influenciador_id"]
            isOneToOne: false
            referencedRelation: "mimo_influenciadores"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_influenciadores_limites: {
        Row: {
          ip_hash: string
          janela: string
          tentativas: number
        }
        ComputedFields: never
        Insert: {
          ip_hash: string
          janela: string
          tentativas: number
        }
        Update: {
          ip_hash?: string
          janela?: string
          tentativas?: number
        }
        Relationships: []
      }
      mimo_lead_followup_historico: {
        Row: {
          acao: string
          anterior: Json | null
          ator_id: string
          atual: NonNullable<Json>
          created_at: string
          empresa_id: string
          follow_id: string
          id: string
          lead_id: string
          operacao_id: string
          requisicao: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          acao: string
          anterior?: Json | null
          ator_id: string
          atual: NonNullable<Json>
          created_at?: string
          empresa_id: string
          follow_id: string
          id?: string
          lead_id: string
          operacao_id: string
          requisicao: NonNullable<Json>
        }
        Update: {
          acao?: string
          anterior?: Json | null
          ator_id?: string
          atual?: NonNullable<Json>
          created_at?: string
          empresa_id?: string
          follow_id?: string
          id?: string
          lead_id?: string
          operacao_id?: string
          requisicao?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "mimo_lead_followup_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_lead_followup_historico_follow_id_fkey"
            columns: ["follow_id"]
            isOneToOne: false
            referencedRelation: "mimo_lead_followups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_lead_followup_historico_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_lead_followups: {
        Row: {
          created_at: string
          empresa_id: string
          estado: string
          id: string
          lead_id: string
          observacao: string
          origem: string
          prazo: string
          responsavel_id: string
          updated_at: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          empresa_id: string
          estado?: string
          id: string
          lead_id: string
          observacao: string
          origem?: string
          prazo: string
          responsavel_id: string
          updated_at?: string
          versao?: number
        }
        Update: {
          created_at?: string
          empresa_id?: string
          estado?: string
          id?: string
          lead_id?: string
          observacao?: string
          origem?: string
          prazo?: string
          responsavel_id?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_lead_followups_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_lead_followups_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_lead_historico: {
        Row: {
          acao: string
          alterado_por: string | null
          anterior: Json | null
          atual: NonNullable<Json>
          created_at: string
          empresa_id: string
          id: string
          lead_id: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          alterado_por?: string | null
          anterior?: Json | null
          atual: NonNullable<Json>
          created_at?: string
          empresa_id: string
          id?: string
          lead_id: string
        }
        Update: {
          acao?: string
          alterado_por?: string | null
          anterior?: Json | null
          atual?: NonNullable<Json>
          created_at?: string
          empresa_id?: string
          id?: string
          lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_lead_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_lead_historico_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_leads: {
        Row: {
          anuncio_origem: string
          campanha_codigo_id: string | null
          campanha_codigo_origem: string | null
          campanha_origem: string
          conversao_em: string | null
          created_at: string
          created_by: string
          email: string
          email_normalizado: string | null
          empresa_id: string
          entrada_em: string
          estado: string
          etapa: string
          id: string
          motivo_perda: string
          motivo_perda_codigo: string | null
          nome_contato: string
          nome_empresa: string
          observacoes: string
          orcamento_estimado: number | null
          origem: string
          perfil: string
          primeiro_contato_whatsapp_em: string | null
          prioridade_revisada: string | null
          prioridade_revisada_em: string | null
          prioridade_revisada_por: string | null
          qualificacao: string
          ramo: string
          responsavel_id: string | null
          telefone: string
          telefone_normalizado: string | null
          ultimo_contato_whatsapp_em: string | null
          updated_at: string
          valor_pedido: number | null
        }
        ComputedFields: never
        Insert: {
          anuncio_origem?: string
          campanha_codigo_id?: string | null
          campanha_codigo_origem?: string | null
          campanha_origem?: string
          conversao_em?: string | null
          created_at?: string
          created_by?: string
          email?: string
          email_normalizado?: string | null
          empresa_id: string
          entrada_em?: string
          estado?: string
          etapa?: string
          id?: string
          motivo_perda?: string
          motivo_perda_codigo?: string | null
          nome_contato?: string
          nome_empresa: string
          observacoes?: string
          orcamento_estimado?: number | null
          origem?: string
          perfil?: string
          primeiro_contato_whatsapp_em?: string | null
          prioridade_revisada?: string | null
          prioridade_revisada_em?: string | null
          prioridade_revisada_por?: string | null
          qualificacao?: string
          ramo?: string
          responsavel_id?: string | null
          telefone?: string
          telefone_normalizado?: string | null
          ultimo_contato_whatsapp_em?: string | null
          updated_at?: string
          valor_pedido?: number | null
        }
        Update: {
          anuncio_origem?: string
          campanha_codigo_id?: string | null
          campanha_codigo_origem?: string | null
          campanha_origem?: string
          conversao_em?: string | null
          created_at?: string
          created_by?: string
          email?: string
          email_normalizado?: string | null
          empresa_id?: string
          entrada_em?: string
          estado?: string
          etapa?: string
          id?: string
          motivo_perda?: string
          motivo_perda_codigo?: string | null
          nome_contato?: string
          nome_empresa?: string
          observacoes?: string
          orcamento_estimado?: number | null
          origem?: string
          perfil?: string
          primeiro_contato_whatsapp_em?: string | null
          prioridade_revisada?: string | null
          prioridade_revisada_em?: string | null
          prioridade_revisada_por?: string | null
          qualificacao?: string
          ramo?: string
          responsavel_id?: string | null
          telefone?: string
          telefone_normalizado?: string | null
          ultimo_contato_whatsapp_em?: string | null
          updated_at?: string
          valor_pedido?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_leads_campanha_codigo_fk"
            columns: ["empresa_id", "campanha_codigo_id"]
            isOneToOne: false
            referencedRelation: "mimo_campanhas_codigos"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_leads_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_meta_ads_importacoes: {
        Row: {
          arquivo_nome: string
          arquivo_sha256: string
          created_at: string
          empresa_id: string
          erros: NonNullable<Json>
          id: string
          importado_por: string
          linhas_atualizadas: number
          linhas_com_erro: number
          linhas_novas: number
          linhas_total: number
          periodo_fim: string | null
          periodo_inicio: string | null
        }
        ComputedFields: never
        Insert: {
          arquivo_nome: string
          arquivo_sha256: string
          created_at?: string
          empresa_id: string
          erros?: NonNullable<Json>
          id?: string
          importado_por: string
          linhas_atualizadas?: number
          linhas_com_erro?: number
          linhas_novas?: number
          linhas_total?: number
          periodo_fim?: string | null
          periodo_inicio?: string | null
        }
        Update: {
          arquivo_nome?: string
          arquivo_sha256?: string
          created_at?: string
          empresa_id?: string
          erros?: NonNullable<Json>
          id?: string
          importado_por?: string
          linhas_atualizadas?: number
          linhas_com_erro?: number
          linhas_novas?: number
          linhas_total?: number
          periodo_fim?: string | null
          periodo_inicio?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_meta_ads_importacoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_meta_ads_metricas: {
        Row: {
          alcance: number | null
          anuncio: string
          anuncio_id: string
          campanha: string
          campanha_id: string
          chave: string
          cliques: number | null
          conjunto: string
          conjunto_id: string
          created_at: string
          data_fim: string
          data_inicio: string
          empresa_id: string
          id: string
          importacao_id: string
          impressoes: number | null
          investimento: number | null
          leads_meta: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alcance?: number | null
          anuncio?: string
          anuncio_id?: string
          campanha: string
          campanha_id?: string
          chave: string
          cliques?: number | null
          conjunto?: string
          conjunto_id?: string
          created_at?: string
          data_fim: string
          data_inicio: string
          empresa_id: string
          id?: string
          importacao_id: string
          impressoes?: number | null
          investimento?: number | null
          leads_meta?: number | null
          updated_at?: string
        }
        Update: {
          alcance?: number | null
          anuncio?: string
          anuncio_id?: string
          campanha?: string
          campanha_id?: string
          chave?: string
          cliques?: number | null
          conjunto?: string
          conjunto_id?: string
          created_at?: string
          data_fim?: string
          data_inicio?: string
          empresa_id?: string
          id?: string
          importacao_id?: string
          impressoes?: number | null
          investimento?: number | null
          leads_meta?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_meta_ads_metricas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_meta_ads_metricas_importacao_id_fkey"
            columns: ["importacao_id"]
            isOneToOne: false
            referencedRelation: "mimo_meta_ads_importacoes"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_meta_conversoes: {
        Row: {
          anuncio_id: string | null
          chave: string
          created_at: string
          ctwa_clid: string | null
          empresa_id: string
          enviado_em: string | null
          erro: string | null
          evento: string
          id: string
          lead_id: string
          ocorrido_em: string
          pedido_id: string | null
          status: string
          tentativas: number
          updated_at: string
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          anuncio_id?: string | null
          chave: string
          created_at?: string
          ctwa_clid?: string | null
          empresa_id: string
          enviado_em?: string | null
          erro?: string | null
          evento: string
          id?: string
          lead_id: string
          ocorrido_em: string
          pedido_id?: string | null
          status?: string
          tentativas?: number
          updated_at?: string
          valor?: number | null
        }
        Update: {
          anuncio_id?: string | null
          chave?: string
          created_at?: string
          ctwa_clid?: string | null
          empresa_id?: string
          enviado_em?: string | null
          erro?: string | null
          evento?: string
          id?: string
          lead_id?: string
          ocorrido_em?: string
          pedido_id?: string | null
          status?: string
          tentativas?: number
          updated_at?: string
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_meta_conversoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_meta_conversoes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_meta_conversoes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_pedidos_conversao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_meta_conversoes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_meta_conversoes_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos_seguros"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_nuvem_carrinhos: {
        Row: {
          checkout_id: string
          email: string
          empresa_id: string
          itens: NonNullable<Json>
          loja_id: string
          moeda: string
          nome: string
          origem_created_at: string
          origem_updated_at: string
          telefone: string
          token_hash: string
          total: number
          url: string | null
        }
        ComputedFields: never
        Insert: {
          checkout_id: string
          email: string
          empresa_id: string
          itens: NonNullable<Json>
          loja_id: string
          moeda: string
          nome: string
          origem_created_at: string
          origem_updated_at: string
          telefone: string
          token_hash: string
          total: number
          url?: string | null
        }
        Update: {
          checkout_id?: string
          email?: string
          empresa_id?: string
          itens?: NonNullable<Json>
          loja_id?: string
          moeda?: string
          nome?: string
          origem_created_at?: string
          origem_updated_at?: string
          telefone?: string
          token_hash?: string
          total?: number
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_nuvem_carrinhos_empresa_id_loja_id_fkey"
            columns: ["empresa_id", "loja_id"]
            isOneToOne: false
            referencedRelation: "mimo_nuvem_lojas"
            referencedColumns: ["empresa_id", "loja_id"]
          },
        ]
      }
      mimo_nuvem_credenciais: {
        Row: {
          atualizado_em: string
          atualizado_por: string
          empresa_id: string
          loja_id: string
          token_cifrado: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por: string
          empresa_id: string
          loja_id: string
          token_cifrado: string
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string
          empresa_id?: string
          loja_id?: string
          token_cifrado?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_nuvem_credenciais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_nuvem_lojas: {
        Row: {
          empresa_id: string
          loja_id: string
          sincronizado_em: string
          sincronizado_por: string
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          loja_id: string
          sincronizado_em?: string
          sincronizado_por: string
        }
        Update: {
          empresa_id?: string
          loja_id?: string
          sincronizado_em?: string
          sincronizado_por?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_nuvem_lojas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_nuvem_oauth_estados: {
        Row: {
          ator_id: string
          consumido_em: string | null
          criado_em: string
          empresa_id: string
          expira_em: string
          finalizado_em: string | null
          hash: string
          loja_id: string
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          consumido_em?: string | null
          criado_em?: string
          empresa_id: string
          expira_em?: string
          finalizado_em?: string | null
          hash: string
          loja_id: string
        }
        Update: {
          ator_id?: string
          consumido_em?: string | null
          criado_em?: string
          empresa_id?: string
          expira_em?: string
          finalizado_em?: string | null
          hash?: string
          loja_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_nuvem_oauth_estados_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_nuvem_pedidos: {
        Row: {
          empresa_id: string
          loja_id: string
          moeda: string
          numero: string
          origem_created_at: string | null
          origem_updated_at: string
          pagamento: string
          pedido_id: string
          status: string
          token_hash: string
          total: number
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          loja_id: string
          moeda: string
          numero: string
          origem_created_at?: string | null
          origem_updated_at: string
          pagamento: string
          pedido_id: string
          status: string
          token_hash: string
          total: number
        }
        Update: {
          empresa_id?: string
          loja_id?: string
          moeda?: string
          numero?: string
          origem_created_at?: string | null
          origem_updated_at?: string
          pagamento?: string
          pedido_id?: string
          status?: string
          token_hash?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_nuvem_pedidos_empresa_id_loja_id_fkey"
            columns: ["empresa_id", "loja_id"]
            isOneToOne: false
            referencedRelation: "mimo_nuvem_lojas"
            referencedColumns: ["empresa_id", "loja_id"]
          },
        ]
      }
      mimo_omie_auditoria: {
        Row: {
          ator_id: string
          created_at: string
          empresa_id: string
          id: string
          mudancas: NonNullable<Json>
          pedido_id: number
          previa_id: string
          resultado: string
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          created_at?: string
          empresa_id: string
          id?: string
          mudancas: NonNullable<Json>
          pedido_id: number
          previa_id: string
          resultado: string
        }
        Update: {
          ator_id?: string
          created_at?: string
          empresa_id?: string
          id?: string
          mudancas?: NonNullable<Json>
          pedido_id?: number
          previa_id?: string
          resultado?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_omie_auditoria_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_omie_auditoria_previa_id_fkey"
            columns: ["previa_id"]
            isOneToOne: false
            referencedRelation: "mimo_omie_previas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_omie_escrita_teste: {
        Row: {
          autorizado_em: string
          autorizado_por: string
          concluido_em: string | null
          detalhe: NonNullable<Json>
          empresa_id: string
          expira_em: string
          pedido_id: number
          previa_id: string | null
          reservado_em: string | null
          resultado: string | null
        }
        ComputedFields: never
        Insert: {
          autorizado_em?: string
          autorizado_por: string
          concluido_em?: string | null
          detalhe?: NonNullable<Json>
          empresa_id: string
          expira_em?: string
          pedido_id: number
          previa_id?: string | null
          reservado_em?: string | null
          resultado?: string | null
        }
        Update: {
          autorizado_em?: string
          autorizado_por?: string
          concluido_em?: string | null
          detalhe?: NonNullable<Json>
          empresa_id?: string
          expira_em?: string
          pedido_id?: number
          previa_id?: string | null
          reservado_em?: string | null
          resultado?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_omie_escrita_teste_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_omie_escrita_teste_previa_id_fkey"
            columns: ["previa_id"]
            isOneToOne: false
            referencedRelation: "mimo_omie_previas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_omie_faturamento_teste: {
        Row: {
          ator_id: string
          atualizado_em: string
          chave_app: string
          codigo_integracao: string
          codigo_omie: number | null
          empresa_id: string
          estado: string
          hash_pedido: string
          pedido_id: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          atualizado_em?: string
          chave_app: string
          codigo_integracao: string
          codigo_omie?: number | null
          empresa_id: string
          estado: string
          hash_pedido: string
          pedido_id: string
          versao: number
        }
        Update: {
          ator_id?: string
          atualizado_em?: string
          chave_app?: string
          codigo_integracao?: string
          codigo_omie?: number | null
          empresa_id?: string
          estado?: string
          hash_pedido?: string
          pedido_id?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_omie_faturamento_teste_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_omie_faturamento_teste_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "mimo_pedidos_conversao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_omie_faturamento_teste_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "mimo_tira_pedidos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_omie_faturamento_teste_pedido_id_fkey"
            columns: ["pedido_id"]
            isOneToOne: true
            referencedRelation: "mimo_tira_pedidos_seguros"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_omie_previas: {
        Row: {
          ator_id: string
          chave_idempotencia: string
          created_at: string
          empresa_id: string
          estado: string
          expira_em: string
          id: string
          mudancas: NonNullable<Json>
          pedido_id: number
          versao: string
        }
        ComputedFields: never
        Insert: {
          ator_id: string
          chave_idempotencia: string
          created_at?: string
          empresa_id: string
          estado?: string
          expira_em?: string
          id?: string
          mudancas: NonNullable<Json>
          pedido_id: number
          versao: string
        }
        Update: {
          ator_id?: string
          chave_idempotencia?: string
          created_at?: string
          empresa_id?: string
          estado?: string
          expira_em?: string
          id?: string
          mudancas?: NonNullable<Json>
          pedido_id?: number
          versao?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_omie_previas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_omie_vendedor_canal: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          canal: string
          empresa_id: string
          vendedor_codigo: number
          vendedor_nome: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          canal: string
          empresa_id: string
          vendedor_codigo: number
          vendedor_nome?: string
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          canal?: string
          empresa_id?: string
          vendedor_codigo?: number
          vendedor_nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_omie_vendedor_canal_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_omie_vendedor_canal_historico: {
        Row: {
          alterado_em: string
          alterado_por: string | null
          canal: string | null
          empresa_id: string
          id: number
          vendedor_codigo: number
        }
        ComputedFields: never
        Insert: {
          alterado_em?: string
          alterado_por?: string | null
          canal?: string | null
          empresa_id: string
          id?: number
          vendedor_codigo: number
        }
        Update: {
          alterado_em?: string
          alterado_por?: string | null
          canal?: string | null
          empresa_id?: string
          id?: number
          vendedor_codigo?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_omie_vendedor_canal_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_pricing_documentos: {
        Row: {
          created_at: string
          created_by: string
          dados: NonNullable<Json>
          empresa_id: string
          id: string
          tipo: string
          updated_at: string
          updated_by: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          dados: NonNullable<Json>
          empresa_id: string
          id?: string
          tipo: string
          updated_at?: string
          updated_by: string
          versao?: number
        }
        Update: {
          created_at?: string
          created_by?: string
          dados?: NonNullable<Json>
          empresa_id?: string
          id?: string
          tipo?: string
          updated_at?: string
          updated_by?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_pricing_documentos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_pricing_historico: {
        Row: {
          autor: string
          created_at: string
          dados: NonNullable<Json>
          documento_id: string
          empresa_id: string
          hash: string | null
          id: string
          origem: string | null
          versao: number
        }
        ComputedFields: never
        Insert: {
          autor: string
          created_at?: string
          dados: NonNullable<Json>
          documento_id: string
          empresa_id: string
          hash?: string | null
          id?: string
          origem?: string | null
          versao: number
        }
        Update: {
          autor?: string
          created_at?: string
          dados?: NonNullable<Json>
          documento_id?: string
          empresa_id?: string
          hash?: string | null
          id?: string
          origem?: string | null
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_pricing_historico_documento_id_fkey"
            columns: ["documento_id"]
            isOneToOne: false
            referencedRelation: "mimo_pricing_documentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_pricing_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_pricing_origens: {
        Row: {
          created_at: string
          dados: NonNullable<Json>
          empresa_id: string
          hash: string
          origem: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dados: NonNullable<Json>
          empresa_id: string
          hash: string
          origem: string
        }
        Update: {
          created_at?: string
          dados?: NonNullable<Json>
          empresa_id?: string
          hash?: string
          origem?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_pricing_origens_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_prospeccao_campanhas: {
        Row: {
          aviso: string
          created_at: string
          criado_por: string
          empresa_id: string
          estado: string
          filtros: NonNullable<Json>
          id: string
          limite_diario: number
          mensagem: string
          nome: string
          updated_at: string
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          aviso?: string
          created_at?: string
          criado_por: string
          empresa_id: string
          estado?: string
          filtros?: NonNullable<Json>
          id?: string
          limite_diario?: number
          mensagem: string
          nome: string
          updated_at?: string
          vinculo_id: string
        }
        Update: {
          aviso?: string
          created_at?: string
          criado_por?: string
          empresa_id?: string
          estado?: string
          filtros?: NonNullable<Json>
          id?: string
          limite_diario?: number
          mensagem?: string
          nome?: string
          updated_at?: string
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_prospeccao_campanhas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_prospeccao_campanhas_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_prospeccao_envios: {
        Row: {
          campanha_id: string
          contato_id: string | null
          created_at: string
          empresa_id: string
          enviado_em: string | null
          estado: string
          id: string
          message_id: string | null
          motivo: string
          nome: string
          ordem: number
          reserva: string | null
          reservado_em: string | null
          telefone: string
          texto: string
          unidade: string
          unidade_id: string
        }
        ComputedFields: never
        Insert: {
          campanha_id: string
          contato_id?: string | null
          created_at?: string
          empresa_id: string
          enviado_em?: string | null
          estado?: string
          id?: string
          message_id?: string | null
          motivo?: string
          nome?: string
          ordem?: never
          reserva?: string | null
          reservado_em?: string | null
          telefone: string
          texto?: string
          unidade?: string
          unidade_id: string
        }
        Update: {
          campanha_id?: string
          contato_id?: string | null
          created_at?: string
          empresa_id?: string
          enviado_em?: string | null
          estado?: string
          id?: string
          message_id?: string | null
          motivo?: string
          nome?: string
          ordem?: never
          reserva?: string | null
          reservado_em?: string | null
          telefone?: string
          texto?: string
          unidade?: string
          unidade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_prospeccao_envios_empresa_id_campanha_id_fkey"
            columns: ["empresa_id", "campanha_id"]
            isOneToOne: false
            referencedRelation: "mimo_prospeccao_campanhas"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_prospeccao_envios_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_prospeccao_envios_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: false
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_recuperacao_config: {
        Row: {
          ativo: boolean
          ator_id: string
          atualizado_em: string
          empresa_id: string
          inicio_em: string
          loja_id: string
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          ator_id: string
          atualizado_em?: string
          empresa_id: string
          inicio_em?: string
          loja_id: string
          vinculo_id: string
        }
        Update: {
          ativo?: boolean
          ator_id?: string
          atualizado_em?: string
          empresa_id?: string
          inicio_em?: string
          loja_id?: string
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_recuperacao_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_recuperacao_config_empresa_id_loja_id_fkey"
            columns: ["empresa_id", "loja_id"]
            isOneToOne: false
            referencedRelation: "mimo_nuvem_lojas"
            referencedColumns: ["empresa_id", "loja_id"]
          },
          {
            foreignKeyName: "mimo_recuperacao_config_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_recuperacao_fila: {
        Row: {
          canal: string
          checkout_id: string
          criado_em: string
          empresa_id: string
          enviada_em: string | null
          estado: string
          etapa: number
          id: string
          loja_id: string
          message_id: string | null
          motivo: string | null
          previsto_em: string
          reserva: string | null
          reservado_em: string | null
          solicitado_em: string | null
          solicitado_por: string | null
          telefone: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          canal?: string
          checkout_id: string
          criado_em?: string
          empresa_id: string
          enviada_em?: string | null
          estado?: string
          etapa?: number
          id?: string
          loja_id: string
          message_id?: string | null
          motivo?: string | null
          previsto_em: string
          reserva?: string | null
          reservado_em?: string | null
          solicitado_em?: string | null
          solicitado_por?: string | null
          telefone: string
          token_hash: string
        }
        Update: {
          canal?: string
          checkout_id?: string
          criado_em?: string
          empresa_id?: string
          enviada_em?: string | null
          estado?: string
          etapa?: number
          id?: string
          loja_id?: string
          message_id?: string | null
          motivo?: string | null
          previsto_em?: string
          reserva?: string | null
          reservado_em?: string | null
          solicitado_em?: string | null
          solicitado_por?: string | null
          telefone?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_recuperacao_fila_empresa_id_loja_id_checkout_id_fkey"
            columns: ["empresa_id", "loja_id", "checkout_id"]
            isOneToOne: false
            referencedRelation: "mimo_nuvem_carrinhos"
            referencedColumns: ["empresa_id", "loja_id", "checkout_id"]
          },
        ]
      }
      mimo_recuperacao_supressoes: {
        Row: {
          criado_em: string
          empresa_id: string
          motivo: string
          telefone: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          empresa_id: string
          motivo: string
          telefone: string
        }
        Update: {
          criado_em?: string
          empresa_id?: string
          motivo?: string
          telefone?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_recuperacao_supressoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_rep_comerciais: {
        Row: {
          ativo: boolean
          atualizado_por: string
          chave: string
          comissao_bps: number
          created_at: string
          criado_por: string
          email: string
          empresa_id: string
          id: string
          nome: string
          observacoes: string
          telefone: string
          updated_at: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_por: string
          chave: string
          comissao_bps: number
          created_at?: string
          criado_por: string
          email?: string
          empresa_id: string
          id?: string
          nome: string
          observacoes?: string
          telefone?: string
          updated_at?: string
          versao?: number
        }
        Update: {
          ativo?: boolean
          atualizado_por?: string
          chave?: string
          comissao_bps?: number
          created_at?: string
          criado_por?: string
          email?: string
          empresa_id?: string
          id?: string
          nome?: string
          observacoes?: string
          telefone?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_rep_comerciais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_rep_comerciais_clientes: {
        Row: {
          atualizado_por: string
          empresa_id: string
          motivo: string
          representante_id: string | null
          unidade_id: string
          updated_at: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          atualizado_por: string
          empresa_id: string
          motivo: string
          representante_id?: string | null
          unidade_id: string
          updated_at?: string
          versao?: number
        }
        Update: {
          atualizado_por?: string
          empresa_id?: string
          motivo?: string
          representante_id?: string | null
          unidade_id?: string
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_rep_comerciais_clientes_empresa_id_representante_id_fkey"
            columns: ["empresa_id", "representante_id"]
            isOneToOne: false
            referencedRelation: "mimo_rep_comerciais"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_rep_comerciais_clientes_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: true
            referencedRelation: "mimo_carteira_lista"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_rep_comerciais_clientes_empresa_id_unidade_id_fkey"
            columns: ["empresa_id", "unidade_id"]
            isOneToOne: true
            referencedRelation: "mimo_carteira_unidades"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_rep_comerciais_historico: {
        Row: {
          acao: string
          antes: Json | null
          ator_id: string
          created_at: string
          depois: Json | null
          empresa_id: string
          entidade: string
          id: number
          referencia: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          antes?: Json | null
          ator_id: string
          created_at?: string
          depois?: Json | null
          empresa_id: string
          entidade: string
          id?: never
          referencia: string
        }
        Update: {
          acao?: string
          antes?: Json | null
          ator_id?: string
          created_at?: string
          depois?: Json | null
          empresa_id?: string
          entidade?: string
          id?: never
          referencia?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_rep_comerciais_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_rep_comerciais_territorios: {
        Row: {
          empresa_id: string
          estado: string
          principal: boolean
          regiao: string
          representante_id: string
          uf: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          estado?: string
          principal: boolean
          regiao?: string
          representante_id: string
          uf: string
          updated_at?: string
        }
        Update: {
          empresa_id?: string
          estado?: string
          principal?: boolean
          regiao?: string
          representante_id?: string
          uf?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_rep_comerciais_territorio_empresa_id_representante_id_fkey"
            columns: ["empresa_id", "representante_id"]
            isOneToOne: false
            referencedRelation: "mimo_rep_comerciais"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_representantes: {
        Row: {
          aviso_versao: string
          carteira_clientes: number | null
          cidade: string
          consentimento: boolean
          core: string
          created_at: string
          disponibilidade: string | null
          email: string
          empresa_id: string
          etapa: string
          excluido_em: string | null
          excluido_por: string | null
          experiencia: string
          id: string
          marcas_atuais: string
          motivacao: string | null
          nome: string
          notas: string
          principais_clientes: string | null
          regiao_atuacao: string
          segmentos: string[]
          uf: string
          updated_at: string
          versao: number
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          aviso_versao?: string
          carteira_clientes?: number | null
          cidade: string
          consentimento: boolean
          core: string
          created_at?: string
          disponibilidade?: string | null
          email: string
          empresa_id: string
          etapa?: string
          excluido_em?: string | null
          excluido_por?: string | null
          experiencia: string
          id?: string
          marcas_atuais?: string
          motivacao?: string | null
          nome: string
          notas?: string
          principais_clientes?: string | null
          regiao_atuacao: string
          segmentos: string[]
          uf: string
          updated_at?: string
          versao?: number
          whatsapp: string
        }
        Update: {
          aviso_versao?: string
          carteira_clientes?: number | null
          cidade?: string
          consentimento?: boolean
          core?: string
          created_at?: string
          disponibilidade?: string | null
          email?: string
          empresa_id?: string
          etapa?: string
          excluido_em?: string | null
          excluido_por?: string | null
          experiencia?: string
          id?: string
          marcas_atuais?: string
          motivacao?: string | null
          nome?: string
          notas?: string
          principais_clientes?: string | null
          regiao_atuacao?: string
          segmentos?: string[]
          uf?: string
          updated_at?: string
          versao?: number
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_representantes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_representantes_historico: {
        Row: {
          acao: string
          ator_id: string | null
          created_at: string
          empresa_id: string
          etapa: string
          id: string
          notas: string
          representante_id: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          ator_id?: string | null
          created_at?: string
          empresa_id: string
          etapa: string
          id?: string
          notas: string
          representante_id: string
        }
        Update: {
          acao?: string
          ator_id?: string | null
          created_at?: string
          empresa_id?: string
          etapa?: string
          id?: string
          notas?: string
          representante_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_representantes_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_representantes_historico_representante_id_fkey"
            columns: ["representante_id"]
            isOneToOne: false
            referencedRelation: "mimo_representantes"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_representantes_limites: {
        Row: {
          ip_hash: string
          janela: string
          tentativas: number
        }
        ComputedFields: never
        Insert: {
          ip_hash: string
          janela: string
          tentativas: number
        }
        Update: {
          ip_hash?: string
          janela?: string
          tentativas?: number
        }
        Relationships: []
      }
      mimo_revenda_inscricoes: {
        Row: {
          created_at: string
          empresa_id: string
          id: string
          lead_id: string
          minimo_centavos: number
          respostas: NonNullable<Json>
          telefone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          empresa_id: string
          id: string
          lead_id: string
          minimo_centavos?: number
          respostas: NonNullable<Json>
          telefone: string
        }
        Update: {
          created_at?: string
          empresa_id?: string
          id?: string
          lead_id?: string
          minimo_centavos?: number
          respostas?: NonNullable<Json>
          telefone?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_revenda_inscricoes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_revenda_inscricoes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_revenda_limites: {
        Row: {
          inicio: string
          ip_hash: string
          quantidade: number
        }
        ComputedFields: never
        Insert: {
          inicio: string
          ip_hash: string
          quantidade: number
        }
        Update: {
          inicio?: string
          ip_hash?: string
          quantidade?: number
        }
        Relationships: []
      }
      mimo_tira_config: {
        Row: {
          brindes: NonNullable<Json>
          caixas: NonNullable<Json>
          catalogo: NonNullable<Json>
          empresa_id: string
          modelos: NonNullable<Json>
          taxas: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brindes?: NonNullable<Json>
          caixas?: NonNullable<Json>
          catalogo?: NonNullable<Json>
          empresa_id: string
          modelos?: NonNullable<Json>
          taxas?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          brindes?: NonNullable<Json>
          caixas?: NonNullable<Json>
          catalogo?: NonNullable<Json>
          empresa_id?: string
          modelos?: NonNullable<Json>
          taxas?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_config_historico: {
        Row: {
          autor_id: string
          config: NonNullable<Json>
          created_at: string
          empresa_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          autor_id: string
          config: NonNullable<Json>
          created_at?: string
          empresa_id: string
          id?: string
        }
        Update: {
          autor_id?: string
          config?: NonNullable<Json>
          created_at?: string
          empresa_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_config_historico_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_links_pedido: {
        Row: {
          criado_em: string
          criado_por: string
          empresa_id: string
          expira_em: string
          id: string
          lead_id: string
          token_hash: string
          usado_em: string | null
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por: string
          empresa_id: string
          expira_em: string
          id?: string
          lead_id: string
          token_hash: string
          usado_em?: string | null
        }
        Update: {
          criado_em?: string
          criado_por?: string
          empresa_id?: string
          expira_em?: string
          id?: string
          lead_id?: string
          token_hash?: string
          usado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_links_pedido_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_tira_links_pedido_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_pedidos: {
        Row: {
          cancelado_em: string | null
          cancelado_por: string | null
          created_at: string
          documento: NonNullable<Json>
          empresa_id: string
          frete: number
          id: string
          lead_id: string
          motivo_cancelamento: string | null
          numero: number
          pix: Json | null
          produtos: number
          recebimentos: NonNullable<Json>
          status: string
          total: number
          updated_at: string
          versao: number
        }
        ComputedFields: never
        Insert: {
          cancelado_em?: string | null
          cancelado_por?: string | null
          created_at?: string
          documento: NonNullable<Json>
          empresa_id: string
          frete?: number
          id: string
          lead_id: string
          motivo_cancelamento?: string | null
          numero?: never
          pix?: Json | null
          produtos?: number
          recebimentos?: NonNullable<Json>
          status?: string
          total?: number
          updated_at?: string
          versao?: number
        }
        Update: {
          cancelado_em?: string | null
          cancelado_por?: string | null
          created_at?: string
          documento?: NonNullable<Json>
          empresa_id?: string
          frete?: number
          id?: string
          lead_id?: string
          motivo_cancelamento?: string | null
          numero?: never
          pix?: Json | null
          produtos?: number
          recebimentos?: NonNullable<Json>
          status?: string
          total?: number
          updated_at?: string
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_pedidos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_tira_pedidos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_propostas: {
        Row: {
          arquivo: string
          autor_id: string
          created_at: string
          documento: NonNullable<Json>
          empresa_id: string
          hash: string
          id: string
          numero: string
          pedido_id: string
          sequencia: number
          versao: number
        }
        ComputedFields: never
        Insert: {
          arquivo: string
          autor_id: string
          created_at?: string
          documento: NonNullable<Json>
          empresa_id: string
          hash: string
          id: string
          numero: string
          pedido_id: string
          sequencia: number
          versao: number
        }
        Update: {
          arquivo?: string
          autor_id?: string
          created_at?: string
          documento?: NonNullable<Json>
          empresa_id?: string
          hash?: string
          id?: string
          numero?: string
          pedido_id?: string
          sequencia?: number
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_propostas_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_pedidos_conversao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_tira_propostas_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_tira_propostas_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos_seguros"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_tira_versoes: {
        Row: {
          acao: string
          autor_id: string
          created_at: string
          detalhes: NonNullable<Json>
          documento: NonNullable<Json>
          empresa_id: string
          id: string
          pedido_id: string
          snapshot: NonNullable<Json>
          versao: number
        }
        ComputedFields: never
        Insert: {
          acao: string
          autor_id: string
          created_at?: string
          detalhes?: NonNullable<Json>
          documento: NonNullable<Json>
          empresa_id: string
          id?: string
          pedido_id: string
          snapshot: NonNullable<Json>
          versao: number
        }
        Update: {
          acao?: string
          autor_id?: string
          created_at?: string
          detalhes?: NonNullable<Json>
          documento?: NonNullable<Json>
          empresa_id?: string
          id?: string
          pedido_id?: string
          snapshot?: NonNullable<Json>
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_versoes_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_pedidos_conversao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_tira_versoes_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_tira_versoes_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos_seguros"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
      mimo_vendas_mensais: {
        Row: {
          ajustes: NonNullable<Json>
          competencia: string
          demonstrativo: NonNullable<Json>
          empresa_id: string
        }
        ComputedFields: never
        Insert: {
          ajustes?: NonNullable<Json>
          competencia: string
          demonstrativo: NonNullable<Json>
          empresa_id: string
        }
        Update: {
          ajustes?: NonNullable<Json>
          competencia?: string
          demonstrativo?: NonNullable<Json>
          empresa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_vendas_mensais_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_whatsapp_diagnosticos: {
        Row: {
          codigo: string
          created_at: string
          empresa_id: string
          id: string
          message_id: string | null
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          codigo: string
          created_at?: string
          empresa_id: string
          id?: string
          message_id?: string | null
          vinculo_id: string
        }
        Update: {
          codigo?: string
          created_at?: string
          empresa_id?: string
          id?: string
          message_id?: string | null
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_whatsapp_diagnosticos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_whatsapp_diagnosticos_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_whatsapp_eventos: {
        Row: {
          contato_em: string
          created_at: string
          direcao: string
          empresa_id: string
          id: string
          lead_id: string | null
          message_id: string
          referencia_anuncio: Json | null
          texto: string
          vinculo_id: string
        }
        ComputedFields: never
        Insert: {
          contato_em: string
          created_at?: string
          direcao: string
          empresa_id: string
          id?: string
          lead_id?: string | null
          message_id: string
          referencia_anuncio?: Json | null
          texto: string
          vinculo_id: string
        }
        Update: {
          contato_em?: string
          created_at?: string
          direcao?: string
          empresa_id?: string
          id?: string
          lead_id?: string | null
          message_id?: string
          referencia_anuncio?: Json | null
          texto?: string
          vinculo_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_whatsapp_eventos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_whatsapp_eventos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_whatsapp_eventos_vinculo_id_fkey"
            columns: ["vinculo_id"]
            isOneToOne: false
            referencedRelation: "mimo_whatsapp_vinculos"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_whatsapp_vinculos: {
        Row: {
          ativo: boolean
          confirmado_em: string
          confirmado_por: string
          created_at: string
          empresa_id: string
          finalidade: string | null
          id: string
          instancia_id: string | null
          numero_comercial: string
          owner_id: string
          token_sha256: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          confirmado_em?: string
          confirmado_por: string
          created_at?: string
          empresa_id: string
          finalidade?: string | null
          id?: string
          instancia_id?: string | null
          numero_comercial: string
          owner_id: string
          token_sha256: string
        }
        Update: {
          ativo?: boolean
          confirmado_em?: string
          confirmado_por?: string
          created_at?: string
          empresa_id?: string
          finalidade?: string | null
          id?: string
          instancia_id?: string | null
          numero_comercial?: string
          owner_id?: string
          token_sha256?: string
        }
        Relationships: [
          {
            foreignKeyName: "mimo_whatsapp_vinculos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      notificacoes: {
        Row: {
          created_at: string
          descricao: string | null
          id: string
          lida: boolean
          link: string | null
          tipo: string
          titulo: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descricao?: string | null
          id?: string
          lida?: boolean
          link?: string | null
          tipo: string
          titulo: string
          user_id: string
        }
        Update: {
          created_at?: string
          descricao?: string | null
          id?: string
          lida?: boolean
          link?: string | null
          tipo?: string
          titulo?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          default_intervalo_segundos: number
          email: string | null
          envio_dias_semana: number[]
          envio_horario_fim: string
          envio_horario_inicio: string
          envios_hoje: number
          envios_hoje_data: string | null
          envios_pausados_ate: string | null
          erros_envio_consecutivos: number
          fila_envio_ativa: boolean
          fila_envios_ativa: boolean
          fila_pausada: boolean
          followup_dias: number[]
          foto_url: string | null
          id: string
          kiwify_order_id: string | null
          limite_diario_customizado: number | null
          nome: string | null
          plano: string
          pular_preview_wa: boolean
          senha_definida: boolean
          token_acesso: string | null
          uazapi_conectado_em: string | null
          uazapi_instance_status: string
          uazapi_instance_token: string | null
          uazapi_numero: string | null
          uazapi_ultimo_ping: string | null
          updated_at: string
          wa_api_key: string | null
          wa_display_name: string | null
          wa_instance_name: string | null
          wa_meta_business_id: string | null
          wa_meta_phone_id: string | null
          wa_meta_token: string | null
          wa_method: string | null
          wa_provider: string | null
          wa_server_url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_intervalo_segundos?: number
          email?: string | null
          envio_dias_semana?: number[]
          envio_horario_fim?: string
          envio_horario_inicio?: string
          envios_hoje?: number
          envios_hoje_data?: string | null
          envios_pausados_ate?: string | null
          erros_envio_consecutivos?: number
          fila_envio_ativa?: boolean
          fila_envios_ativa?: boolean
          fila_pausada?: boolean
          followup_dias?: number[]
          foto_url?: string | null
          id: string
          kiwify_order_id?: string | null
          limite_diario_customizado?: number | null
          nome?: string | null
          plano?: string
          pular_preview_wa?: boolean
          senha_definida?: boolean
          token_acesso?: string | null
          uazapi_conectado_em?: string | null
          uazapi_instance_status?: string
          uazapi_instance_token?: string | null
          uazapi_numero?: string | null
          uazapi_ultimo_ping?: string | null
          updated_at?: string
          wa_api_key?: string | null
          wa_display_name?: string | null
          wa_instance_name?: string | null
          wa_meta_business_id?: string | null
          wa_meta_phone_id?: string | null
          wa_meta_token?: string | null
          wa_method?: string | null
          wa_provider?: string | null
          wa_server_url?: string | null
        }
        Update: {
          created_at?: string
          default_intervalo_segundos?: number
          email?: string | null
          envio_dias_semana?: number[]
          envio_horario_fim?: string
          envio_horario_inicio?: string
          envios_hoje?: number
          envios_hoje_data?: string | null
          envios_pausados_ate?: string | null
          erros_envio_consecutivos?: number
          fila_envio_ativa?: boolean
          fila_envios_ativa?: boolean
          fila_pausada?: boolean
          followup_dias?: number[]
          foto_url?: string | null
          id?: string
          kiwify_order_id?: string | null
          limite_diario_customizado?: number | null
          nome?: string | null
          plano?: string
          pular_preview_wa?: boolean
          senha_definida?: boolean
          token_acesso?: string | null
          uazapi_conectado_em?: string | null
          uazapi_instance_status?: string
          uazapi_instance_token?: string | null
          uazapi_numero?: string | null
          uazapi_ultimo_ping?: string | null
          updated_at?: string
          wa_api_key?: string | null
          wa_display_name?: string | null
          wa_instance_name?: string | null
          wa_meta_business_id?: string | null
          wa_meta_phone_id?: string | null
          wa_meta_token?: string | null
          wa_method?: string | null
          wa_provider?: string | null
          wa_server_url?: string | null
        }
        Relationships: []
      }
      prospeccao_auto_config: {
        Row: {
          ativo: boolean
          cidade: string
          created_at: string
          enviados_hoje: number
          intervalo_segundos: number
          last_sent_at: string | null
          limite_diario: number
          nicho: string
          score_min: number
          template_id: string | null
          template_mensagem: string | null
          ultimo_run_data: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          cidade?: string
          created_at?: string
          enviados_hoje?: number
          intervalo_segundos?: number
          last_sent_at?: string | null
          limite_diario?: number
          nicho?: string
          score_min?: number
          template_id?: string | null
          template_mensagem?: string | null
          ultimo_run_data?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          cidade?: string
          created_at?: string
          enviados_hoje?: number
          intervalo_segundos?: number
          last_sent_at?: string | null
          limite_diario?: number
          nicho?: string
          score_min?: number
          template_id?: string | null
          template_mensagem?: string | null
          ultimo_run_data?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospeccao_auto_config_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "templates"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          window_start?: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      regioes_prospectadas: {
        Row: {
          cidade: string
          estado: string
          id: string
          status_cor: Database["public"]["Enums"]["regiao_cor"]
          total_leads: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cidade: string
          estado: string
          id?: string
          status_cor?: Database["public"]["Enums"]["regiao_cor"]
          total_leads?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cidade?: string
          estado?: string
          id?: string
          status_cor?: Database["public"]["Enums"]["regiao_cor"]
          total_leads?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      security_logs: {
        Row: {
          created_at: string
          details: Json | null
          event_type: string
          id: string
          identifier: string | null
          ip: string | null
          reason: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: Json | null
          event_type: string
          id?: string
          identifier?: string | null
          ip?: string | null
          reason?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          details?: Json | null
          event_type?: string
          id?: string
          identifier?: string | null
          ip?: string | null
          reason?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      sequencia_execucoes: {
        Row: {
          cancelada: boolean
          concluida: boolean
          created_at: string
          etapa_atual: number
          etapas: NonNullable<Json>
          id: string
          lead_id: string
          parada_por_resposta: boolean
          pausada: boolean
          sequencia_id: string
          started_at: string
          status_inicial: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancelada?: boolean
          concluida?: boolean
          created_at?: string
          etapa_atual?: number
          etapas?: NonNullable<Json>
          id?: string
          lead_id: string
          parada_por_resposta?: boolean
          pausada?: boolean
          sequencia_id: string
          started_at?: string
          status_inicial?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cancelada?: boolean
          concluida?: boolean
          created_at?: string
          etapa_atual?: number
          etapas?: NonNullable<Json>
          id?: string
          lead_id?: string
          parada_por_resposta?: boolean
          pausada?: boolean
          sequencia_id?: string
          started_at?: string
          status_inicial?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sequencia_execucoes_sequencia_id_fkey"
            columns: ["sequencia_id"]
            isOneToOne: false
            referencedRelation: "sequencias"
            referencedColumns: ["id"]
          },
        ]
      }
      sequencias: {
        Row: {
          ativa: boolean
          created_at: string
          etapas: NonNullable<Json>
          id: string
          nome: string
          objetivo: string
          parar_ao_fechar: boolean
          parar_ao_mover_crm: boolean
          parar_ao_responder: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativa?: boolean
          created_at?: string
          etapas?: NonNullable<Json>
          id?: string
          nome: string
          objetivo?: string
          parar_ao_fechar?: boolean
          parar_ao_mover_crm?: boolean
          parar_ao_responder?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          ativa?: boolean
          created_at?: string
          etapas?: NonNullable<Json>
          id?: string
          nome?: string
          objetivo?: string
          parar_ao_fechar?: boolean
          parar_ao_mover_crm?: boolean
          parar_ao_responder?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suporte_tickets: {
        Row: {
          assunto: string
          created_at: string
          descricao: string
          id: string
          status: string
          tipo: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assunto: string
          created_at?: string
          descricao: string
          id?: string
          status?: string
          tipo: string
          updated_at?: string
          user_id: string
        }
        Update: {
          assunto?: string
          created_at?: string
          descricao?: string
          id?: string
          status?: string
          tipo?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      templates: {
        Row: {
          created_at: string
          custom: boolean
          id: string
          mensagem: string
          nome: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom?: boolean
          id?: string
          mensagem: string
          nome: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          custom?: boolean
          id?: string
          mensagem?: string
          nome?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      uazapi_instancias: {
        Row: {
          conectado_em: string | null
          created_at: string
          id: string
          nome: string | null
          numero: string | null
          status: string
          status_disparo: string
          tipo: string
          token: string | null
          ultimo_ping: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conectado_em?: string | null
          created_at?: string
          id?: string
          nome?: string | null
          numero?: string | null
          status?: string
          status_disparo?: string
          tipo: string
          token?: string | null
          ultimo_ping?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          conectado_em?: string | null
          created_at?: string
          id?: string
          nome?: string | null
          numero?: string | null
          status?: string
          status_disparo?: string
          tipo?: string
          token?: string | null
          ultimo_ping?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      webhook_configs: {
        Row: {
          ativo: boolean
          created_at: string
          eventos: string[]
          id: string
          secret: string | null
          updated_at: string
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          created_at?: string
          eventos?: string[]
          id?: string
          secret?: string | null
          updated_at?: string
          url: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          eventos?: string[]
          id?: string
          secret?: string | null
          updated_at?: string
          url?: string
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_conexoes: {
        Row: {
          created_at: string
          id: string
          numero: string | null
          qr_code: string | null
          status: string
          ultimo_ping: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          numero?: string | null
          qr_code?: string | null
          status?: string
          ultimo_ping?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          numero?: string | null
          qr_code?: string | null
          status?: string
          ultimo_ping?: string | null
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      mimo_analises_credito_situacao: {
        Row: {
          anulada_em: string | null
          anulada_motivo: string | null
          anulada_por_nome: string | null
          arquivo_mime: string | null
          arquivo_nome: string | null
          arquivo_tamanho: number | null
          cliente_nome: string | null
          condicao: string | null
          decidido_em: string | null
          decidido_por: string | null
          decidido_por_nome: string | null
          decisao: string | null
          documento: string | null
          empresa_id: string | null
          etapa_atual: number | null
          etapas: Json | null
          id: string | null
          limite_centavos: number | null
          observacao: string | null
          registrado_em: string | null
          registrado_por: string | null
          registrado_por_nome: string | null
          versao: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "mimo_analises_credito_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_carteira_lista: {
        Row: {
          canal: string | null
          cidade: string | null
          classe: string | null
          cnpj: string | null
          created_at: string | null
          empresa_id: string | null
          grupo: string | null
          id: string | null
          instagram: string | null
          nome: string | null
          observacoes: string | null
          proxima_acao: string | null
          razao_social: string | null
          rede: string | null
          responsavel_id: string | null
          situacao: string | null
          uf: string | null
          ultimo_contato: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          canal?: string | null
          cidade?: string | null
          classe?: string | null
          cnpj?: string | null
          created_at?: string | null
          empresa_id?: string | null
          grupo?: string | null
          id?: string | null
          instagram?: string | null
          nome?: string | null
          observacoes?: string | null
          proxima_acao?: never
          razao_social?: string | null
          rede?: string | null
          responsavel_id?: string | null
          situacao?: string | null
          uf?: string | null
          ultimo_contato?: never
          updated_at?: string | null
        }
        Update: {
          canal?: string | null
          cidade?: string | null
          classe?: string | null
          cnpj?: string | null
          created_at?: string | null
          empresa_id?: string | null
          grupo?: string | null
          id?: string | null
          instagram?: string | null
          nome?: string | null
          observacoes?: string | null
          proxima_acao?: never
          razao_social?: string | null
          rede?: string | null
          responsavel_id?: string | null
          situacao?: string | null
          uf?: string | null
          ultimo_contato?: never
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_carteira_unidades_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_pedidos_conversao: {
        Row: {
          empresa_id: string | null
          id: string | null
          lead_id: string | null
          primeira_confirmacao: string | null
          status: string | null
          total: number | null
        }
        ComputedFields: never
        Insert: {
          empresa_id?: string | null
          id?: string | null
          lead_id?: string | null
          primeira_confirmacao?: never
          status?: string | null
          total?: number | null
        }
        Update: {
          empresa_id?: string | null
          id?: string | null
          lead_id?: string | null
          primeira_confirmacao?: never
          status?: string | null
          total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_pedidos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_tira_pedidos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_config_segura: {
        Row: {
          brindes: Json | null
          caixas: Json | null
          catalogo: Json | null
          empresa_id: string | null
          modelos: Json | null
          taxas: Json | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brindes?: never
          caixas?: Json | null
          catalogo?: Json | null
          empresa_id?: string | null
          modelos?: Json | null
          taxas?: Json | null
          updated_at?: string | null
        }
        Update: {
          brindes?: never
          caixas?: Json | null
          catalogo?: Json | null
          empresa_id?: string | null
          modelos?: Json | null
          taxas?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: true
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_pedidos_seguros: {
        Row: {
          created_at: string | null
          documento: Json | null
          empresa_id: string | null
          frete: number | null
          id: string | null
          lead_id: string | null
          numero: number | null
          pix: Json | null
          produtos: number | null
          recebimentos: Json | null
          status: string | null
          total: number | null
          updated_at: string | null
          versao: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          documento?: never
          empresa_id?: string | null
          frete?: number | null
          id?: string | null
          lead_id?: string | null
          numero?: number | null
          pix?: Json | null
          produtos?: number | null
          recebimentos?: Json | null
          status?: string | null
          total?: number | null
          updated_at?: string | null
          versao?: number | null
        }
        Update: {
          created_at?: string | null
          documento?: never
          empresa_id?: string | null
          frete?: number | null
          id?: string | null
          lead_id?: string | null
          numero?: number | null
          pix?: Json | null
          produtos?: number | null
          recebimentos?: Json | null
          status?: string | null
          total?: number | null
          updated_at?: string | null
          versao?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mimo_tira_pedidos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mimo_tira_pedidos_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "mimo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      mimo_tira_versoes_seguras: {
        Row: {
          acao: string | null
          autor_id: string | null
          created_at: string | null
          detalhes: Json | null
          documento: Json | null
          empresa_id: string | null
          id: string | null
          pedido_id: string | null
          snapshot: Json | null
          versao: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "mimo_tira_versoes_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_pedidos_conversao"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_tira_versoes_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos"
            referencedColumns: ["empresa_id", "id"]
          },
          {
            foreignKeyName: "mimo_tira_versoes_empresa_id_pedido_id_fkey"
            columns: ["empresa_id", "pedido_id"]
            isOneToOne: false
            referencedRelation: "mimo_tira_pedidos_seguros"
            referencedColumns: ["empresa_id", "id"]
          },
        ]
      }
    }
    Functions: {
      calcular_score_lead: {
        Args: {
          _avaliacao: number
          _site_url: string
          _tem_whatsapp: boolean
          _tipo_site: string
          _tipo_telefone: string
          _total_avaliacoes: number
        }
        Returns: number
      }
      check_login_lockout: { Args: { _email_hash: string }; Returns: string }
      check_rate_limit: {
        Args: { _key: string; _max: number; _window_secs: number }
        Returns: boolean
      }
      classificar_telefone: { Args: { _tel: string }; Returns: string }
      cleanup_rate_limits: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      clear_login_lockout: { Args: { _email_hash: string }; Returns: undefined }
      empresa_papel_de: {
        Args: { _empresa_id: string; _user_id: string }
        Returns: Database["public"]["Enums"]["empresa_papel"]
      }
      is_dono: { Args: { _user_id: string }; Returns: boolean }
      is_membro_empresa: {
        Args: { _empresa_id: string; _user_id: string }
        Returns: boolean
      }
      mimo_agente_audio: { Args: { _p: Json }; Returns: Json }
      mimo_agente_auditoria_iniciar: {
        Args: {
          _ator: string
          _auditadas: number
          _candidatas: number
          _empresa: string
          _fim: string
          _inicio: string
        }
        Returns: string
      }
      mimo_agente_auditoria_itens_registrar: {
        Args: {
          _ator: string
          _auditoria: string
          _empresa: string
          _itens: Json
        }
        Returns: number
      }
      mimo_agente_avisar_representante: {
        Args: { _conversa: string; _evento: string; _texto: string }
        Returns: string
      }
      mimo_agente_chave_telefone: { Args: { _numero: string }; Returns: string }
      mimo_agente_encaminhar_grupo: {
        Args: { _fila: string; _recuperar?: boolean }
        Returns: string
      }
      mimo_agente_enfileirar: {
        Args: {
          _conversa: string
          _direcao: string
          _evento: string
          _message_id: string
          _texto: string
        }
        Returns: undefined
      }
      mimo_agente_followup_agendar: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mimo_agente_material: {
        Args: {
          _ator: string
          _empresa: string
          _id: string
          _mime?: string
          _nome?: string
          _path?: string
          _tipo?: string
        }
        Returns: undefined
      }
      mimo_agente_operar: {
        Args: { _acao: string; _ator: string; _empresa: string; _p?: Json }
        Returns: Json
      }
      mimo_agente_pode_ver: {
        Args: { _ator: string; _empresa: string; _lead: string }
        Returns: boolean
      }
      mimo_agente_preencher_lead: {
        Args: { _conversa: string }
        Returns: boolean
      }
      mimo_agente_receber_piloto: {
        Args: {
          _contato_em: string
          _from_me: boolean
          _hash: string
          _message_id: string
          _owner: string
          _telefone: string
          _texto: string
          _vinculo: string
        }
        Returns: boolean
      }
      mimo_agente_telefone_excluido: {
        Args: { _empresa: string; _numero: string }
        Returns: boolean
      }
      mimo_agente_worker: { Args: { _acao: string; _p?: Json }; Returns: Json }
      mimo_alterar_papel: {
        Args: {
          _empresa: string
          _papel: Database["public"]["Enums"]["empresa_papel"]
          _user: string
        }
        Returns: undefined
      }
      mimo_assumir_lead: { Args: { _lead: string }; Returns: boolean }
      mimo_carteira_atividade: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_carteira_atribuir: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_carteira_cnpj_valido: { Args: { valor: string }; Returns: boolean }
      mimo_carteira_contato: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_carteira_contexto_leitura: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mimo_carteira_exigir_unidade: {
        Args: { _empresa: string; _unidade: string }
        Returns: undefined
      }
      mimo_carteira_gravar: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_carteira_importar: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_carteira_negociar: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_carteira_papel: { Args: { _empresa: string }; Returns: string }
      mimo_catalogo_chat: {
        Args: { _ator: string; _empresa: string; _lead: string }
        Returns: string
      }
      mimo_codigo_campanha_anular_investimento: {
        Args: { _empresa: string; _id: string; _motivo: string }
        Returns: undefined
      }
      mimo_codigo_campanha_gestor: {
        Args: { _empresa: string; _uid: string }
        Returns: boolean
      }
      mimo_codigo_campanha_lancar_investimento: {
        Args: {
          _codigo: string
          _competencia: string
          _descricao: string
          _empresa: string
          _valor_centavos: number
        }
        Returns: string
      }
      mimo_codigo_campanha_por_anuncio: {
        Args: { _anuncio: string; _empresa: string }
        Returns: string
      }
      mimo_codigo_campanha_preencher_historico: {
        Args: { _empresa: string }
        Returns: number
      }
      mimo_codigo_campanha_salvar: {
        Args: {
          _ativo: boolean
          _campanhas_meta: string[]
          _codigo: string
          _descricao: string
          _empresa: string
          _id: string
          _nome: string
          _versao: number
        }
        Returns: Json
      }
      mimo_comercial_auxiliar_reservar: {
        Args: { _ator: string; _empresa: string; _slot: string }
        Returns: Json
      }
      mimo_comercial_capacidade: { Args: { _empresa: string }; Returns: number }
      mimo_comercial_responsaveis: {
        Args: { _empresa: string }
        Returns: {
          nome: string
          papel: string
          user_id: string
        }[]
      }
      mimo_comercial_telefone_interno: {
        Args: { _empresa: string; _numero: string }
        Returns: boolean
      }
      mimo_comercial_vincular: {
        Args: {
          _ator: string
          _empresa: string
          _finalidade: string
          _hash: string
          _instancia: string
          _numero: string
        }
        Returns: string
      }
      mimo_comissao_time_definir_meta: {
        Args: {
          _empresa: string
          _meta_centavos: number
          _vendedor: string
          _versao: number
          _vigente_desde: string
        }
        Returns: number
      }
      mimo_comissao_time_definir_taxas: {
        Args: {
          _boleto_bps: number
          _boleto_meta_bps: number
          _cartao_bps: number
          _cartao_meta_bps: number
          _empresa: string
          _pix_bps: number
          _pix_meta_bps: number
          _versao: number
          _vigente_desde: string
        }
        Returns: number
      }
      mimo_conversa_comercial: {
        Args: {
          _acao: string
          _ator: string
          _empresa: string
          _lead: string
          _p: Json
        }
        Returns: Json
      }
      mimo_convidar_membro: {
        Args: {
          _email: string
          _empresa: string
          _papel: Database["public"]["Enums"]["empresa_papel"]
        }
        Returns: string
      }
      mimo_credito_anular: {
        Args: {
          _ator: string
          _empresa: string
          _id: string
          _motivo: string
          _versao: number
        }
        Returns: Json
      }
      mimo_credito_decidir: {
        Args: {
          _ator: string
          _condicao: string
          _decisao: string
          _empresa: string
          _id: string
          _limite: number
          _versao: number
        }
        Returns: Json
      }
      mimo_credito_decidir_etapa: {
        Args: {
          _ator: string
          _condicao: string
          _empresa: string
          _etapa: number
          _id: string
          _limite: number
          _resultado: string
          _versao: number
        }
        Returns: Json
      }
      mimo_credito_fluxo_copia: { Args: { _empresa: string }; Returns: Json }
      mimo_credito_fluxo_salvar: {
        Args: {
          _ator: string
          _empresa: string
          _etapas: Json
          _versao: number
        }
        Returns: Json
      }
      mimo_credito_nome_ator: { Args: { _ator: string }; Returns: string }
      mimo_credito_papel_ator: {
        Args: {
          _ator: string
          _empresa: string
          _papeis: Database["public"]["Enums"]["empresa_papel"][]
        }
        Returns: string
      }
      mimo_credito_registrar: {
        Args: {
          _arquivo_nome: string
          _ator: string
          _cliente_nome: string
          _condicao: string
          _decisao: string
          _documento: string
          _empresa: string
          _id: string
          _limite: number
          _mime: string
          _observacao: string
          _tamanho: number
        }
        Returns: Json
      }
      mimo_definir_ativo: {
        Args: { _ativo: boolean; _empresa: string; _user: string }
        Returns: undefined
      }
      mimo_documento_valido: { Args: { _doc: string }; Returns: boolean }
      mimo_email_autorizar: {
        Args: { _id: string; _reserva: string; _versao: string }
        Returns: Json
      }
      mimo_email_concluir: {
        Args: {
          _estado: string
          _id: string
          _message?: string
          _motivo?: string
          _reserva: string
        }
        Returns: Json
      }
      mimo_email_configurar: {
        Args: { _ativo: boolean; _ator: string; _empresa: string }
        Returns: Json
      }
      mimo_email_credencial_ler: {
        Args: { _ator: string; _empresa: string }
        Returns: Json
      }
      mimo_email_descadastrar: { Args: { _id: string }; Returns: Json }
      mimo_email_descadastro_contexto: { Args: { _id: string }; Returns: Json }
      mimo_email_diagnostico: {
        Args: { _ator: string; _checkouts: string[]; _empresa: string }
        Returns: Json
      }
      mimo_email_oauth_consumir: { Args: { _hash: string }; Returns: Json }
      mimo_email_oauth_falhar: {
        Args: { _ator: string; _empresa: string; _hash: string }
        Returns: Json
      }
      mimo_email_oauth_iniciar: {
        Args: {
          _ator: string
          _empresa: string
          _hash: string
          _verificador: string
        }
        Returns: Json
      }
      mimo_email_oauth_salvar: {
        Args: {
          _ator: string
          _cifrado: string
          _empresa: string
          _hash: string
          _loja: string
          _remetente: string
          _sub: string
        }
        Returns: Json
      }
      mimo_email_painel: {
        Args: { _ator: string; _empresa: string }
        Returns: Json
      }
      mimo_email_processamento: { Args: { _empresa: string }; Returns: Json }
      mimo_email_reservar: {
        Args: {
          _ator: string
          _checkout?: string
          _empresa: string
          _loja: string
        }
        Returns: Json
      }
      mimo_email_teste_concluir: {
        Args: {
          _ator: string
          _empresa: string
          _id: string
          _message?: string
        }
        Returns: Json
      }
      mimo_email_teste_reservar: {
        Args: {
          _ator: string
          _email: string
          _empresa: string
          _id: string
          _versao: string
        }
        Returns: Json
      }
      mimo_follow_aviso_ativar: {
        Args: {
          _ativo: boolean
          _empresa: string
          _membro: string
          _versao: number
        }
        Returns: number
      }
      mimo_follow_aviso_autorizar: {
        Args: { _id: string; _reserva: string }
        Returns: boolean
      }
      mimo_follow_aviso_configurar: {
        Args: { _dados: Json; _empresa: string }
        Returns: number
      }
      mimo_follow_aviso_configurar_base: {
        Args: { _dados: Json; _empresa: string }
        Returns: number
      }
      mimo_follow_aviso_elegivel: { Args: { _id: string }; Returns: boolean }
      mimo_follow_aviso_finalizar: {
        Args: {
          _aceita: boolean
          _id: string
          _message_id: string
          _reserva: string
        }
        Returns: boolean
      }
      mimo_follow_aviso_precheck: { Args: { _id: string }; Returns: Json }
      mimo_follow_aviso_reservar: {
        Args: Record<PropertyKey, never>
        Returns: {
          config_versao: number
          created_at: string
          destinatario_id: string
          empresa_id: string
          erro: string | null
          estado: string
          executar_em: string
          follow_id: string
          follow_versao: number
          id: string
          message_id: string | null
          numero: string
          reserva: string | null
          reservada_em: string | null
          tipo: string
          vinculo_id: string
        }
        SetofOptions: {
          from: "*"
          to: "mimo_follow_aviso_fila"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_follow_pode_lead: {
        Args: { _ator: string; _empresa: string; _lead: string }
        Returns: boolean
      }
      mimo_followups_ia_agendar: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mimo_frenet_vincular_remessa: {
        Args: {
          _ator: string
          _codigo: string
          _codigo_anterior: string
          _empresa: string
          _pedido: string
          _servico: string
          _servico_anterior: string
        }
        Returns: undefined
      }
      mimo_importar_meta_ads: {
        Args: {
          _empresa: string
          _erros: Json
          _linhas: Json
          _nome: string
          _sha256: string
          _total: number
        }
        Returns: Json
      }
      mimo_indicadores_equipe: {
        Args: { _empresa_id: string; _fim: string; _inicio: string }
        Returns: {
          faturamento: number
          leads_total: number
          pedidos_fechados: number
          perdidos: number
        }[]
      }
      mimo_influenciador_excluir: {
        Args: { p_id: string; p_versao: number }
        Returns: boolean
      }
      mimo_influenciador_perfil: { Args: { p_valor: string }; Returns: string }
      mimo_influenciador_telefone: {
        Args: { p_valor: string }
        Returns: string
      }
      mimo_inscrever_influenciador: {
        Args: { p_dados: Json; p_ip_hash: string }
        Returns: Json
      }
      mimo_inscrever_representante: {
        Args: { p_dados: Json; p_ip_hash: string }
        Returns: Json
      }
      mimo_inscrever_revenda: {
        Args: { p_dados: Json; p_ip_hash: string }
        Returns: Json
      }
      mimo_inscrever_revenda_v2: {
        Args: { p_dados: Json; p_ip_hash: string }
        Returns: Json
      }
      mimo_lead_campo_manual: {
        Args: { _campo: string; _lead: string }
        Returns: boolean
      }
      mimo_lead_followup_operar: {
        Args: { _dados: Json; _empresa: string }
        Returns: {
          created_at: string
          empresa_id: string
          estado: string
          id: string
          lead_id: string
          observacao: string
          origem: string
          prazo: string
          responsavel_id: string
          updated_at: string
          versao: number
        }
        SetofOptions: {
          from: "*"
          to: "mimo_lead_followups"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_lead_prequalificado_ia: {
        Args: { _empresa: string; _lead: string }
        Returns: boolean
      }
      mimo_leads_em_espera: {
        Args: { _limite?: number }
        Returns: {
          empresa_id: string
          entrada_em: string
          id: string
          nome_contato: string
          nome_empresa: string
          origem: string
          perfil: string
          telefone: string
        }[]
      }
      mimo_listar_membros: {
        Args: { _empresa: string }
        Returns: {
          ativo: boolean
          created_at: string
          email: string
          leads_atribuidos: number
          nome: string
          papel: Database["public"]["Enums"]["empresa_papel"]
          user_id: string
        }[]
      }
      mimo_meta_conversoes_preparar: {
        Args: { _empresa: string; _final8: string }
        Returns: number
      }
      mimo_meus_leads_prequalificados: {
        Args: Record<PropertyKey, never>
        Returns: {
          entrada_em: string
          id: string
          nome_contato: string
          nome_empresa: string
          telefone: string
        }[]
      }
      mimo_normalizar_telefone: { Args: { valor: string }; Returns: string }
      mimo_nuvem_oauth_acesso: {
        Args: { _ator: string; _empresa: string }
        Returns: undefined
      }
      mimo_nuvem_oauth_consumir: {
        Args: { _hash: string }
        Returns: {
          ator_id: string
          empresa_id: string
          loja_id: string
        }[]
      }
      mimo_nuvem_oauth_falhar: {
        Args: { _ator: string; _empresa: string; _hash: string; _loja: string }
        Returns: undefined
      }
      mimo_nuvem_oauth_iniciar: {
        Args: { _ator: string; _empresa: string; _hash: string; _loja: string }
        Returns: undefined
      }
      mimo_nuvem_oauth_ler: {
        Args: { _ator: string; _empresa: string; _loja: string }
        Returns: string
      }
      mimo_nuvem_oauth_salvar: {
        Args: {
          _ator: string
          _cifrado: string
          _empresa: string
          _hash: string
          _loja: string
        }
        Returns: undefined
      }
      mimo_nuvem_sincronizar: {
        Args: {
          _ator: string
          _carrinhos: Json
          _empresa: string
          _loja: string
          _pedidos: Json
        }
        Returns: undefined
      }
      mimo_omie_confirmar: {
        Args: {
          p_ator: string
          p_empresa: string
          p_id: string
          p_versao: string
        }
        Returns: string
      }
      mimo_omie_escrita_concluir: {
        Args: {
          p_ator: string
          p_detalhe: Json
          p_empresa: string
          p_id: string
          p_resultado: string
        }
        Returns: boolean
      }
      mimo_omie_escrita_reservar: {
        Args: {
          p_ator: string
          p_empresa: string
          p_id: string
          p_versao: string
        }
        Returns: string
      }
      mimo_omie_preparar: {
        Args: {
          p_ator: string
          p_empresa: string
          p_idempotencia: string
          p_mudancas: Json
          p_pedido: number
          p_versao: string
        }
        Returns: string
      }
      mimo_omie_registrar_faturamento_teste: {
        Args: {
          _acao: string
          _app: string
          _ator: string
          _codigo_omie?: number
          _empresa: string
          _hash_pedido: string
          _pedido: string
          _versao: number
        }
        Returns: Json
      }
      mimo_omie_teste_autorizar: {
        Args: { p_ator: string; p_empresa: string; p_pedido: number }
        Returns: number
      }
      mimo_omie_vendedor_canal_definir: {
        Args: {
          _canal: string
          _empresa: string
          _nome: string
          _vendedor: number
        }
        Returns: undefined
      }
      mimo_pricing_salvar: {
        Args: {
          _dados: Json
          _empresa: string
          _hash?: string
          _id: string
          _origem?: string
          _tipo: string
          _versao: number
        }
        Returns: string
      }
      mimo_prospeccao_concluir: {
        Args: {
          _estado: string
          _id: string
          _message_id?: string
          _motivo?: string
          _reserva: string
          _texto?: string
        }
        Returns: boolean
      }
      mimo_prospeccao_criar: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_prospeccao_estado: {
        Args: { _campanha: string; _empresa: string; _estado: string }
        Returns: string
      }
      mimo_prospeccao_reservar: {
        Args: { _agora?: string; _intervalo_minutos?: number }
        Returns: {
          campanha_id: string
          empresa_id: string
          id: string
          mensagem: string
          nome: string
          reserva: string
          telefone: string
          unidade: string
          vinculo_id: string
        }[]
      }
      mimo_quentes_grupo: { Args: { _acao: string; _p?: Json }; Returns: Json }
      mimo_quentes_operar: { Args: { _acao: string; _p?: Json }; Returns: Json }
      mimo_quentes_reacoes: {
        Args: { _acao: string; _p?: Json }
        Returns: Json
      }
      mimo_reatribuir_leads: {
        Args: {
          _de?: string
          _empresa: string
          _lead_ids?: string[]
          _para: string
        }
        Returns: number
      }
      mimo_receber_whatsapp: {
        Args: {
          _contato_em: string
          _from_me: boolean
          _message_id: string
          _nome: string
          _owner: string
          _referencia?: Json
          _telefone: string
          _texto: string
          _token_sha256: string
          _vinculo: string
        }
        Returns: string
      }
      mimo_receber_whatsapp_comercial: {
        Args: {
          _contato_em: string
          _from_me: boolean
          _message_id: string
          _nome: string
          _owner: string
          _telefone: string
          _texto: string
          _token_sha256: string
          _vinculo: string
        }
        Returns: string
      }
      mimo_recuperacao_autorizar: {
        Args: { _id: string; _reserva: string }
        Returns: boolean
      }
      mimo_recuperacao_concluir: {
        Args: {
          _estado: string
          _id: string
          _message_id?: string
          _motivo?: string
          _reserva: string
        }
        Returns: undefined
      }
      mimo_recuperacao_configurar: {
        Args: {
          _ativo: boolean
          _ator: string
          _empresa: string
          _loja: string
          _vinculo: string
        }
        Returns: undefined
      }
      mimo_recuperacao_diagnostico: {
        Args: { _ator: string; _checkouts: string[]; _empresa: string }
        Returns: Json
      }
      mimo_recuperacao_indicadores: {
        Args: { _ator: string; _empresa: string }
        Returns: Json
      }
      mimo_recuperacao_pausar: {
        Args: { _ator: string; _empresa: string }
        Returns: undefined
      }
      mimo_recuperacao_reservar: {
        Args: { _empresa: string }
        Returns: {
          canal: string
          checkout_id: string
          criado_em: string
          empresa_id: string
          enviada_em: string | null
          estado: string
          etapa: number
          id: string
          loja_id: string
          message_id: string | null
          motivo: string | null
          previsto_em: string
          reserva: string | null
          reservado_em: string | null
          solicitado_em: string | null
          solicitado_por: string | null
          telefone: string
          token_hash: string
        }[]
        SetofOptions: {
          from: "*"
          to: "mimo_recuperacao_fila"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      mimo_recuperacao_reservar_manual: {
        Args: {
          _ator: string
          _checkout: string
          _empresa: string
          _loja: string
        }
        Returns: {
          canal: string
          checkout_id: string
          criado_em: string
          empresa_id: string
          enviada_em: string | null
          estado: string
          etapa: number
          id: string
          loja_id: string
          message_id: string | null
          motivo: string | null
          previsto_em: string
          reserva: string | null
          reservado_em: string | null
          solicitado_em: string | null
          solicitado_por: string | null
          telefone: string
          token_hash: string
        }[]
        SetofOptions: {
          from: "*"
          to: "mimo_recuperacao_fila"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      mimo_recuperacao_vinculo_ia: {
        Args: { _empresa: string }
        Returns: string
      }
      mimo_rep_chave: { Args: { _nome: string }; Returns: string }
      mimo_rep_comerciais_importar: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_rep_comercial_cliente: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_rep_comercial_salvar: {
        Args: { _dados: Json; _empresa: string }
        Returns: Json
      }
      mimo_rep_definir_territorios: {
        Args: {
          _ator: string
          _empresa: string
          _rep: string
          _territorios: Json
        }
        Returns: number
      }
      mimo_rep_exigir_gestao: { Args: { _empresa: string }; Returns: string }
      mimo_rep_uf_valida: { Args: { _uf: string }; Returns: boolean }
      mimo_representante_excluir: {
        Args: { p_id: string; p_versao: number }
        Returns: boolean
      }
      mimo_reservar_desenho: {
        Args: {
          p_hash: string
          p_id: string
          p_instagram: string
          p_ip_hash: string
          p_mime: string
          p_tamanho: number
        }
        Returns: Json
      }
      mimo_retomada_agendar: {
        Args: {
          _ate: string
          _empresa: string
          _limite?: number
          _vinculo: string
        }
        Returns: number
      }
      mimo_retomada_elegivel: {
        Args: { _empresa: string; _lead: string; _vinculo: string }
        Returns: boolean
      }
      mimo_revenda_lead_por_telefone: {
        Args: { p_empresa: string; p_telefone: string }
        Returns: string
      }
      mimo_tira_assinatura_ok: { Args: { _d: Json; c: Json }; Returns: boolean }
      mimo_tira_ator: {
        Args: {
          _ator: string
          _empresa: string
          _gestao: boolean
          _lead: string
        }
        Returns: string
      }
      mimo_tira_configurar: {
        Args: {
          _ator: string
          _brindes: Json
          _caixas: Json
          _catalogo: Json
          _empresa: string
          _modelos: Json
          _taxas: Json
          _versao: string
        }
        Returns: {
          brindes: NonNullable<Json>
          caixas: NonNullable<Json>
          catalogo: NonNullable<Json>
          empresa_id: string
          modelos: NonNullable<Json>
          taxas: NonNullable<Json>
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "mimo_tira_config"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_tira_envio_separado: { Args: { i: Json }; Returns: boolean }
      mimo_tira_link_consultar: {
        Args: { _token_hash: string }
        Returns: {
          catalogo: Json
          empresa_id: string
          expira_em: string
          lead_id: string
          lead_nome: string
          usado_em: string
        }[]
      }
      mimo_tira_link_criar: {
        Args: {
          _ator: string
          _empresa: string
          _expira_em: string
          _lead: string
          _token_hash: string
        }
        Returns: Json
      }
      mimo_tira_link_enviar: {
        Args: { _minimo: number; _quantidades: Json; _token_hash: string }
        Returns: {
          cancelado_em: string | null
          cancelado_por: string | null
          created_at: string
          documento: NonNullable<Json>
          empresa_id: string
          frete: number
          id: string
          lead_id: string
          motivo_cancelamento: string | null
          numero: number
          pix: Json | null
          produtos: number
          recebimentos: NonNullable<Json>
          status: string
          total: number
          updated_at: string
          versao: number
        }
        SetofOptions: {
          from: "*"
          to: "mimo_tira_pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_tira_pode_ler: {
        Args: { _empresa: string; _pedido: string }
        Returns: boolean
      }
      mimo_tira_pronto: { Args: { _d: Json }; Returns: boolean }
      mimo_tira_proposta: {
        Args: {
          _arquivo: string
          _ator: string
          _documento: Json
          _empresa: string
          _hash: string
          _id: string
          _pedido: string
          _versao: number
        }
        Returns: {
          id: string
          numero: string
        }[]
      }
      mimo_tira_receber: {
        Args: {
          _ator: string
          _empresa: string
          _id: string
          _operacao: string
          _valor: number
          _versao: number
        }
        Returns: {
          cancelado_em: string | null
          cancelado_por: string | null
          created_at: string
          documento: NonNullable<Json>
          empresa_id: string
          frete: number
          id: string
          lead_id: string
          motivo_cancelamento: string | null
          numero: number
          pix: Json | null
          produtos: number
          recebimentos: NonNullable<Json>
          status: string
          total: number
          updated_at: string
          versao: number
        }
        SetofOptions: {
          from: "*"
          to: "mimo_tira_pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_tira_redigir: { Args: { _doc: Json }; Returns: Json }
      mimo_tira_salvar: {
        Args: {
          _ator: string
          _documento: Json
          _empresa: string
          _frete: number
          _id: string
          _origem?: number
          _produtos: number
          _total: number
          _versao: number
        }
        Returns: {
          cancelado_em: string | null
          cancelado_por: string | null
          created_at: string
          documento: NonNullable<Json>
          empresa_id: string
          frete: number
          id: string
          lead_id: string
          motivo_cancelamento: string | null
          numero: number
          pix: Json | null
          produtos: number
          recebimentos: NonNullable<Json>
          status: string
          total: number
          updated_at: string
          versao: number
        }
        SetofOptions: {
          from: "*"
          to: "mimo_tira_pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_tira_status: {
        Args: {
          _ator: string
          _empresa: string
          _faturado: string
          _id: string
          _motivo: string
          _status: string
          _versao: number
        }
        Returns: {
          cancelado_em: string | null
          cancelado_por: string | null
          created_at: string
          documento: NonNullable<Json>
          empresa_id: string
          frete: number
          id: string
          lead_id: string
          motivo_cancelamento: string | null
          numero: number
          pix: Json | null
          produtos: number
          recebimentos: NonNullable<Json>
          status: string
          total: number
          updated_at: string
          versao: number
        }
        SetofOptions: {
          from: "*"
          to: "mimo_tira_pedidos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mimo_tira_totais: { Args: { _d: Json }; Returns: Json }
      mimo_tira_transicao_ok: {
        Args: { _de: string; _para: string }
        Returns: boolean
      }
      mimo_tira_versionar: {
        Args: {
          _acao: string
          _ator: string
          _detalhes: Json
          p: Omit<
            Database["public"]["Tables"]["mimo_tira_pedidos"]["Row"],
            Database["public"]["Tables"]["mimo_tira_pedidos"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      mimo_tira_volumes_principais: { Args: { _d: Json }; Returns: Json }
      mimo_uf_de_texto: { Args: { _texto: string }; Returns: string }
      mimo_vendas_definir_valor: {
        Args: {
          _competencia: string
          _dia: string
          _empresa: string
          _esperado: number
          _valor: number
        }
        Returns: Json
      }
      mimo_verificar_duplicados: {
        Args: {
          _email: string
          _empresa: string
          _ignorar?: string
          _telefone: string
        }
        Returns: {
          criterio: string
          etapa: string
          lead_id: string
          nome_empresa: string
          visivel: boolean
        }[]
      }
      pode_ver_mimo_lead: {
        Args: { _lead_id: string; _user_id: string }
        Returns: boolean
      }
      register_login_failure: { Args: { _email_hash: string }; Returns: string }
      reservar_lotes_ia_debounce: {
        Args: { _lock_ms?: number; _silencio_ms?: number; _teto_ms?: number }
        Returns: {
          debounce_buffer: Json
          id: string
          lead_id: string
          uazapi_instancia_id: string
          user_id: string
        }[]
      }
      tem_papel_empresa: {
        Args: {
          _empresa_id: string
          _papeis: Database["public"]["Enums"]["empresa_papel"][]
          _user_id: string
        }
        Returns: boolean
      }
      track_funnel_event: {
        Args: { _event_name: string; _plan_id?: string; _source?: string }
        Returns: undefined
      }
    }
    Enums: {
      campanha_status:
        | "rascunho"
        | "agendada"
        | "em_andamento"
        | "pausada"
        | "concluida"
      empresa_papel:
        | "administrador"
        | "gestor"
        | "vendedor"
        | "marketing"
        | "administrativo"
        | "lider_marketing"
      regiao_cor: "azul" | "verde" | "vermelho" | "amarelo"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      campanha_status: [
        "rascunho",
        "agendada",
        "em_andamento",
        "pausada",
        "concluida",
      ],
      empresa_papel: [
        "administrador",
        "gestor",
        "vendedor",
        "marketing",
        "administrativo",
        "lider_marketing",
      ],
      regiao_cor: ["azul", "verde", "vermelho", "amarelo"],
    },
  },
} as const
