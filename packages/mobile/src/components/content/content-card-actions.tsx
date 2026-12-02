import { Ionicons } from '@expo/vector-icons';
import { useCSSVariable } from 'uniwind';
import { Button } from '@/components/ui/button';

export function ContentCardActions({
  title,
  onPress,
  className,
}: {
  title: string;
  onPress: () => void;
  className?: string;
}) {
  const color = String(useCSSVariable('--color-muted-foreground') ?? '');
  return (
    <Button
      variant='ghost'
      size='icon'
      accessibilityLabel={`Actions for ${title}`}
      className={className}
      onPress={onPress}
    >
      <Ionicons name='ellipsis-horizontal' size={20} color={color} />
    </Button>
  );
}
