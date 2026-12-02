import { describe, expect, it, vi } from 'vitest';
import { salvarResiliente } from './mimo-tira-salvar-resiliente';
import { mensagemErroTira } from './mimo-tira-erros';

const timeout = { data: null, error: { code: '', message: 'upstream request timeout' } };
const ok = { data: { id: 'p1' }, error: null };
const gravado = () => ({ id: 'p1' });

describe('salvarResiliente', () => {
  it('sucesso direto não confere nem repete', async () => {
    const chamar = vi.fn().mockResolvedValue(ok), conferir = vi.fn();
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(ok);
    expect(chamar).toHaveBeenCalledTimes(1);
    expect(conferir).not.toHaveBeenCalled();
  });
  it('recusa de regra não é repetida', async () => {
    const recusa = { data: null, error: { message: 'item inválido' } };
    const chamar = vi.fn().mockResolvedValue(recusa), conferir = vi.fn();
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(recusa);
    expect(chamar).toHaveBeenCalledTimes(1);
  });
  it('tempo esgotado mas já gravado pelo próprio usuário: sucesso sem repetir', async () => {
    const chamar = vi.fn().mockResolvedValue(timeout), conferir = vi.fn().mockResolvedValue(true);
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(ok);
    expect(chamar).toHaveBeenCalledTimes(1);
  });
  it('tempo esgotado sem gravação: repete uma vez', async () => {
    const chamar = vi.fn().mockResolvedValueOnce(timeout).mockResolvedValueOnce(ok), conferir = vi.fn().mockResolvedValue(false);
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(ok);
    expect(chamar).toHaveBeenCalledTimes(2);
  });
  it('primeira terminou depois: conflito na repetição vira sucesso se a versão é do usuário', async () => {
    const conflito = { data: null, error: { code: '40001', message: 'conflito' } };
    const chamar = vi.fn().mockResolvedValueOnce(timeout).mockResolvedValueOnce(conflito);
    const conferir = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(ok);
  });
  it('conflito com versão de outra pessoa continua conflito', async () => {
    const conflito = { data: null, error: { code: '40001', message: 'conflito' } };
    const chamar = vi.fn().mockResolvedValueOnce(timeout).mockResolvedValueOnce(conflito), conferir = vi.fn().mockResolvedValue(false);
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(conflito);
  });
  it('conferência indisponível não repete às cegas', async () => {
    const chamar = vi.fn().mockResolvedValue(timeout), conferir = vi.fn().mockResolvedValue(null);
    expect(await salvarResiliente(chamar, conferir, gravado)).toEqual(timeout);
    expect(chamar).toHaveBeenCalledTimes(1);
  });
});

describe('mensagemErroTira com tempo esgotado', () => {
  it('explica e pede para salvar de novo, sem referência', () => {
    const log = vi.fn();
    const m = mensagemErroTira({ code: '', message: 'upstream request timeout' }, 'salvar', [], log);
    expect(m).toMatch(/demorou para responder/);
    expect(m).not.toMatch(/referência/);
    expect(log).toHaveBeenCalled();
  });
  it('statement_timeout do Postgres também', () => expect(mensagemErroTira({ code: '57014', message: 'canceling statement due to statement timeout' }, 'alterar o estado')).toMatch(/demorou/));
});
