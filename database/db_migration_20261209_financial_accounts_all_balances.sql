-- INC-005485: Permitir consultar saldos de cuentas activas e inactivas para auditoría y gestión de estado
CREATE OR REPLACE FUNCTION public.get_all_financial_accounts_balances()
RETURNS TABLE(id uuid, name text, type text, currency text, is_active boolean, balance numeric, total_income numeric, total_expense numeric)
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    fa.id,
    fa.name::TEXT,
    fa.type::TEXT,
    fa.currency::TEXT,
    fa.is_active,
    COALESCE(SUM(CASE WHEN ct.type = 'ingreso' THEN ct.amount ELSE -ct.amount END), 0)::NUMERIC as balance,
    COALESCE(SUM(CASE WHEN ct.type = 'ingreso' THEN ct.amount ELSE 0 END), 0)::NUMERIC as total_income,
    COALESCE(SUM(CASE WHEN ct.type = 'egreso' THEN ct.amount ELSE 0 END), 0)::NUMERIC as total_expense
  FROM public.financial_accounts fa
  LEFT JOIN public.cash_transactions ct ON ct.financial_account_id = fa.id
  GROUP BY fa.id, fa.name, fa.type, fa.currency, fa.is_active
  ORDER BY fa.name;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_all_financial_accounts_balances() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_all_financial_accounts_balances() TO service_role;
