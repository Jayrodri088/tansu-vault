/**
 * StellarCarbon Utility Functions
 * Location: src/lib/stellarcarbon-utils.ts
 * 
 * Provides helper functions for integrating StellarCarbon API
 */

import {
  getSinkTxList,
  getCarbonQuote,
  client,
  type SinkTxListResponse,
  type CarbonQuoteResponse,
} from '@stellarcarbon/sc-sdk';
import {
  TransactionBuilder,
  Networks,
  Keypair,
  Horizon,
} from '@stellar/stellar-sdk';

/**
 * Configuration for StellarCarbon integration
 */
export interface StellarCarbonConfig {
  network: 'mainnet' | 'testnet';
  horizonUrl: string;
  sorobanRpcUrl: string;
  networkPassphrase: string;
}

/**
 * Initialize StellarCarbon SDK for testnet or mainnet
 */
export const initializeStellarCarbon = (network: 'mainnet' | 'testnet' = 'testnet') => {
  if (network === 'testnet') {
    client.setConfig({
      baseUrl: 'https://testnet-api.stellarcarbon.io',
    });
  }
  // For mainnet, use default configuration
};

/**
 * Get current CARBON price quote in USD
 */
export const fetchCarbonQuote = async (): Promise<CarbonQuoteResponse | null> => {
  try {
    const { data, error } = await getCarbonQuote();
    
    if (error) {
      console.error('Error fetching carbon quote:', error);
      return null;
    }
    
    return data || null;
  } catch (err) {
    console.error('Failed to fetch carbon quote:', err);
    return null;
  }
};

/**
 * Get sink transaction history for a funder (admin account)
 */
export const fetchSinkHistoryForFunder = async (
  funderPubkey: string
): Promise<SinkTxListResponse | null> => {
  try {
    const { data, error } = await getSinkTxList({
      query: {
        for_funder: funderPubkey,
      },
    });
    
    if (error) {
      console.error('Error fetching funder history:', error);
      return null;
    }
    
    return data || null;
  } catch (err) {
    console.error('Failed to fetch sink history:', err);
    return null;
  }
};

/**
 * Get sink transaction history for a recipient (project/user)
 */
export const fetchSinkHistoryForRecipient = async (
  recipientPubkey: string
): Promise<SinkTxListResponse | null> => {
  try {
    const { data, error } = await getSinkTxList({
      query: {
        for_recipient: recipientPubkey,
      },
    });
    
    if (error) {
      console.error('Error fetching recipient history:', error);
      return null;
    }
    
    return data || null;
  } catch (err) {
    console.error('Failed to fetch recipient history:', err);
    return null;
  }
};

/**
 * Create a sink transaction (returns XDR to be signed)
 * Note: This function is a placeholder - the SDK may not have this method yet
 */
export const createCarbonSinkTransaction = async (
  funderPubkey: string,
  recipientPubkey: string,
  amount: string,
  memo?: string
): Promise<string | null> => {
  try {
    // Call the StellarCarbon API to create a sink transaction
    // The API should return an unsigned XDR that needs to be signed by the funder
    const response = await fetch(`${client.getConfig().baseUrl}/sink/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        funder_pubkey: funderPubkey,
        recipient_pubkey: recipientPubkey,
        amount: amount,
        memo: memo,
      }),
    });

    if (!response.ok) {
      throw new Error(`Failed to create sink transaction: ${response.statusText}`);
    }

    const data = await response.json();
    return data.xdr; // Assuming the API returns { xdr: "..." }
  } catch (err) {
    console.error('Failed to create carbon sink transaction:', err);
    return null;
  }
};

/**
 * Calculate total carbon offset from transaction list
 */
export const calculateTotalCarbonOffset = (
  txList: SinkTxListResponse | null
): number => {
  if (!txList || !Array.isArray(txList) || txList.length === 0) {
    return 0;
  }
  return txList.reduce((total, tx) => {
    return total + (parseFloat(tx.amount) || 0);
  }, 0);
};


/**
 * Sign and submit a carbon sink transaction
 */
export const signAndSubmitSinkTransaction = async (
  xdr: string,
  signerKeypair: Keypair,
  networkPassphrase: string,
  horizonUrl: string
): Promise<{ success: boolean; hash?: string; error?: string }> => {
  try {
    // Parse the XDR
    const transaction = TransactionBuilder.fromXDR(xdr, networkPassphrase);
    
    // Sign the transaction
    transaction.sign(signerKeypair);
    
    // Submit to Horizon
    const horizon = new Horizon.Server(horizonUrl);
    const result = await horizon.submitTransaction(transaction);
    
    return {
      success: true,
      hash: result.hash,
    };
  } catch (err) {
    console.error('Failed to sign and submit transaction:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    };
  }
};

/**
 * Batch create sink transactions for multiple recipients
 * This is used in the admin flow to distribute carbon to all vault users
 */
export const batchCreateSinkTransactions = async (
  funderPubkey: string,
  recipients: Array<{ address: string; amount: string; projectName?: string }>
): Promise<Array<{ recipient: string; xdr: string | null; error?: string }>> => {
  const results: Array<{ recipient: string; xdr: string | null; error?: string }> = [];
  
  for (const recipient of recipients) {
    try {
      const xdr = await createCarbonSinkTransaction(
        funderPubkey,
        recipient.address,
        recipient.amount,
        `Tansu vault carbon offset${recipient.projectName ? ` for ${recipient.projectName}` : ''}`
      );
      
      results.push({
        recipient: recipient.address,
        xdr,
      });
    } catch (err) {
      results.push({
        recipient: recipient.address,
        xdr: null,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }
  
  return results;
};

/**
 * Sign and submit multiple sink transactions
 */
export const batchSignAndSubmitTransactions = async (
  xdrs: Array<{ recipient: string; xdr: string }>,
  signerKeypair: Keypair,
  config: StellarCarbonConfig
): Promise<Array<{ recipient: string; success: boolean; hash?: string; error?: string }>> => {
  const results: Array<{ recipient: string; success: boolean; hash?: string; error?: string }> = [];
  
  for (const { recipient, xdr } of xdrs) {
    const result = await signAndSubmitSinkTransaction(
      xdr,
      signerKeypair,
      config.networkPassphrase,
      config.horizonUrl
    );
    
    results.push({
      recipient,
      success: result.success,
      hash: result.hash,
      error: result.error,
    });
    
    // Add a small delay between submissions to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  
  return results;
};

/**
 * Format carbon amount for display
 */
export const formatCarbonAmount = (amount: number, decimals: number = 2): string => {
  return amount.toFixed(decimals);
};

/**
 * Convert carbon amount to environmental equivalents
 */
export const getCarbonEquivalents = (carbonKg: number) => {
  return {
    trees: Math.round(carbonKg / 20), // Roughly 20kg CO2 per tree per year
    drivingKm: Math.round(carbonKg * 2.5), // Average car emits ~0.4kg CO2 per km
    homeDays: Math.round(carbonKg / 10), // Average home emits ~10kg CO2 per day
    flights: Math.round(carbonKg / 250), // Short-haul flight ~250kg CO2
  };
};

/**
 * Get carbon offset statistics for display
 */
export const getCarbonStatistics = (
  txList: SinkTxListResponse | null
): {
  total: number;
  count: number;
  average: number;
  lastDate?: Date;
  equivalents: ReturnType<typeof getCarbonEquivalents>;
} => {
  const total = calculateTotalCarbonOffset(txList);
  const count = Array.isArray(txList) ? txList.length : 0;
  const average = count > 0 ? total / count : 0;
  
  const lastDate = Array.isArray(txList) && txList[0]?.created_at 
    ? new Date(txList[0].created_at)
    : undefined;
  
  return {
    total,
    count,
    average,
    lastDate,
    equivalents: getCarbonEquivalents(total),
  };
};

/**
 * Validate a Stellar public key
 */
export const isValidStellarPublicKey = (pubkey: string): boolean => {
  try {
    Keypair.fromPublicKey(pubkey);
    return true;
  } catch {
    return false;
  }
};

/**
 * Get transaction details from Stellar
 */
export const getTransactionDetails = async (
  hash: string,
  horizonUrl: string
): Promise<unknown> => {
  try {
    const horizon = new Horizon.Server(horizonUrl);
    const transaction = await horizon.transactions().transaction(hash).call();
    return transaction;
  } catch (err) {
    console.error('Failed to fetch transaction details:', err);
    return null;
  }
};

/**
 * Format date for display
 */
export const formatDate = (date: Date | string | undefined): string => {
  if (!date) return 'Never';
  
  const d = typeof date === 'string' ? new Date(date) : date;
  
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
};

/**
 * Calculate USD value of carbon amount
 */
export const calculateCarbonValueUSD = (
  carbonKg: number,
  pricePerKg: number
): string => {
  return (carbonKg * pricePerKg).toFixed(2);
};

/**
 * Export transaction history to CSV
 */
export const exportTransactionsToCSV = (txList: SinkTxListResponse | null): string => {
  if (!txList || !Array.isArray(txList) || txList.length === 0) {
    return 'No transactions to export';
  }
  
  const headers = ['Date', 'Amount (kg)', 'Funder', 'Recipient', 'Memo', 'Transaction Hash'];
  const rows = txList.map(tx => [
    formatDate(tx.created_at),
    tx.amount,
    tx.funder_pubkey,
    tx.recipient_pubkey,
    tx.memo || '',
    tx.transaction_hash || '',
  ]);
  
  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.join(',')),
  ].join('\n');
  
  return csvContent;
};

/**
 * Download CSV file
 */
export const downloadCSV = (csvContent: string, filename: string = 'carbon-offset-history.csv') => {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};
