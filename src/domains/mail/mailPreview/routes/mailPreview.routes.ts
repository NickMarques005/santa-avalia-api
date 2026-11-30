import { mailTemplates } from '@resources/mail/mailTemplates/mailTemplates';
import express from 'express';
import { systemRateLimitMiddleware } from '@middlewares/rateLimit.middleware';

const mailPreviewRouter = express.Router();

mailPreviewRouter.use(systemRateLimitMiddleware);

mailPreviewRouter.get('/reset-password', (req, res) => {
    const html = mailTemplates.resetPassword({
        name: 'Fernanda Alves',
        resetLink: 'https://santa-avalia.com/redefinir-senha',
    }).html;
    res.send(html);
});

mailPreviewRouter.get('/verify', (req, res) => {
    const html = mailTemplates.verifyAccount({
        name: 'Fernanda Alves',
        role: 'avaliador',
        verifyLink: 'https://santa-avalia.com/verificar',
    }).html;
    res.send(html);
});

mailPreviewRouter.get('/welcome', (req, res) => {
    const html = mailTemplates.welcomeUser({ name: 'Fernanda Alves' }).html;
    res.send(html);
});

mailPreviewRouter.get('/password-updated', (req, res) => {
    const html = mailTemplates.passwordUpdated({ name: 'Fernanda Alves' }).html;
    res.send(html);
});

mailPreviewRouter.get('/account-deactivated', (req, res) => {
    const html = mailTemplates.accountDeactivated({ name: 'Fernanda Alves' }).html;
    res.send(html);
});

mailPreviewRouter.get('/account-restored', (req, res) => {
    const html = mailTemplates.accountRestored({ name: 'Fernanda Alves' }).html;
    res.send(html);
});

mailPreviewRouter.get('/presentation-finished', (req, res) => {
    const html = mailTemplates.presentationFinished({
        name: 'Fernanda Alves',
        presentationName: 'Banca de TCC — Engenharia 2026',
        projectCount: 12,
        evaluationCount: 36,
        resultsUrl: 'https://santa-avalia.com/app/desktop/workspace/minhas-apresentacoes/123/resultados',
    }).html;
    res.send(html);
});

mailPreviewRouter.get('/event-invite', (req, res) => {
    const html = mailTemplates.eventInvite({
        name: 'Fernanda Alves',
        eventName: 'Semana Acadêmica 2025',
        invitedByName: 'Prof. Carlos Mendes',
        respondUrl: 'https://santa-avalia.com/convites/123',
    }).html;
    res.send(html);
});

mailPreviewRouter.get('/event-join-request', (req, res) => {
    const html = mailTemplates.eventJoinRequest({
        organizerName: 'Prof. Carlos Mendes',
        organizerEmail: 'carlos.mendes@unisanta.br',
        requesterName: 'Fernanda Alves',
        eventName: 'Semana Acadêmica 2025',
        respondUrl: 'https://santa-avalia.com/solicitacoes/456',
    }).html;
    res.send(html);
});

mailPreviewRouter.get('/reactivation-link', (req, res) => {
    const html = mailTemplates.accountReactivationLink({
        name: 'Fernanda Alves',
        reactivationLink: 'https://santa-avalia.com/reativar/token-exemplo',
    }).html;
    res.send(html);
});

mailPreviewRouter.get('/reactivation-request', (req, res) => {
    const html = mailTemplates.accountReactivationRequest({ name: 'Fernanda Alves' }).html;
    res.send(html);
});

mailPreviewRouter.get('/request-rejected', (req, res) => {
    const html = mailTemplates.requestRejected({
        name: 'Fernanda Alves',
        requestTitle: 'Reativação de conta — Fernanda Alves',
        rejectionReason:
            'No momento não pretendemos validar sua conta por enquanto, pois o TCC ainda está longo. Daqui a alguns meses iremos reativar as contas dos usuários que não participam desse evento.',
    }).html;
    res.send(html);
});

export default mailPreviewRouter;
