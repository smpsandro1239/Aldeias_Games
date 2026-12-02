export function isConfirmedPosSale(result: unknown): result is { success: true; error?: string } {
  return (
    typeof result === "object" &&
    result !== null &&
    "success" in result &&
    (result as { success?: unknown }).success === true
  );
}
