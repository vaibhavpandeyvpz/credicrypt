/** Validate literal resource names without modifying caller input. */
export function providerValidator(
  provider: string,
  allowed: RegExp,
  maxLength: number,
) {
  return (value: string, field: string) => {
    if (!allowed.test(value))
      throw new TypeError(`${provider} ${field} must match ${allowed}`);
    if (value.length > maxLength)
      throw new RangeError(
        `${provider} ${field} exceeds ${maxLength} characters`,
      );
  };
}
