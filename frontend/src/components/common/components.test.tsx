import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBadge } from './status-badge';
import { FormField } from './form-field';
import { Input } from '@/components/ui/input';

describe('StatusBadge', () => {
  it('renders a readable label (never colour alone)', () => {
    render(<StatusBadge value="UNDER_MAINTENANCE" />);
    expect(screen.getByText('Under maintenance')).toBeInTheDocument();
  });

  it('uses the same semantic tone for the same status everywhere', () => {
    const { container } = render(
      <>
        <StatusBadge value="MISSING" />
        <StatusBadge value="DAMAGED" />
        <StatusBadge value="AVAILABLE" />
      </>,
    );
    const [missing, damaged, available] = container.querySelectorAll('span.inline-flex');
    expect(missing!.className).toContain('bg-danger-soft');
    expect(damaged!.className).toContain('bg-danger-soft');
    expect(available!.className).toContain('bg-success-soft');
  });
});

describe('FormField', () => {
  it('links the label, input and error message for assistive technology', () => {
    render(
      <FormField label="Username" htmlFor="username" error="Enter your username" required>
        <Input />
      </FormField>,
    );
    const input = screen.getByLabelText(/Username/);
    expect(input).toHaveAttribute('id', 'username');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'username-error');
    expect(screen.getByText('Enter your username')).toHaveAttribute('id', 'username-error');
  });

  it('labels a select nested inside a wrapper (e.g. react-hook-form Controller)', async () => {
    const { SelectField } = await import('./select-field');
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const Wrapper = ({ render }: { render: () => React.ReactElement }) => render();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FormField label="Category type" htmlFor="kind" error="Choose the category type" required>
          <Wrapper render={() => <SelectField value="" onChange={() => undefined} options={[{ value: 'A', label: 'A' }]} />} />
        </FormField>
      </QueryClientProvider>,
    );
    const trigger = screen.getByLabelText(/Category type/);
    expect(trigger).toHaveAttribute('role', 'combobox');
    expect(trigger).toHaveAttribute('aria-invalid', 'true');
    expect(trigger).toHaveAttribute('aria-describedby', 'kind-error');
  });

  it('keeps the id on the input when the input has an icon', async () => {
    const { User } = await import('lucide-react');
    render(
      <FormField label="Username" htmlFor="u2">
        <Input icon={User} />
      </FormField>,
    );
    expect(screen.getByLabelText('Username').tagName).toBe('INPUT');
  });
});
