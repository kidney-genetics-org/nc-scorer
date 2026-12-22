// src/config/variantFrequencyConfig.js

export const variantFrequencyConfigVersion = '0.2.0';

export const variantFrequencyConfig = {
  gnomade: {
    label: 'gnomAD exomes',
    // Values arrive pre-formatted by formatFrequencyValue: two decimal places
    // displayed every rare allele as "0.00".
    format: 'text',
    description:
      'Maximum gnomAD exomes allele frequency across co-located records',
    visibility: true,
    style: 'chip',
    font: 'bold',
  },
  gnomadg: {
    label: 'gnomAD genomes',
    format: 'text',
    description:
      'Maximum gnomAD genomes allele frequency across co-located records',
    visibility: true,
    style: 'chip',
    font: 'bold',
  },
  // Add additional frequency fields as needed
};
