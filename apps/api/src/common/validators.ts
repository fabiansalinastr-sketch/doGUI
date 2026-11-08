import { validarCedula, validarRuc, validarTelefonoEc } from '@dogui/shared';
import { ValidateBy } from 'class-validator';

/** Validadores de identificaciones ecuatorianas para DTOs (usan la lógica de @dogui/shared). */

export const IsRucEc = (message = 'El RUC no es válido (revisa el dígito verificador).') =>
  ValidateBy({
    name: 'isRucEc',
    validator: {
      validate: (v) => typeof v === 'string' && validarRuc(v),
      defaultMessage: () => message,
    },
  });

export const IsCedulaEc = (message = 'La cédula no es válida (revisa el dígito verificador).') =>
  ValidateBy({
    name: 'isCedulaEc',
    validator: {
      validate: (v) => typeof v === 'string' && validarCedula(v),
      defaultMessage: () => message,
    },
  });

export const IsTelefonoEc = (message = 'El teléfono no es válido (ej.: 0991234567).') =>
  ValidateBy({
    name: 'isTelefonoEc',
    validator: {
      validate: (v) => typeof v === 'string' && validarTelefonoEc(v),
      defaultMessage: () => message,
    },
  });
