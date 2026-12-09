import { startupAgreementRoute } from '@/shared/contracts/startupAgreement'

if (location.hash === '#' + startupAgreementRoute) void import('./startupAgreementRecord')
else void import('./primary')
