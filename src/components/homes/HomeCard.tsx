import { Link } from 'react-router-dom';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MapPin, Users, Baby, Heart } from 'lucide-react';
import type { HomeWithTrust } from '@/hooks/useHomes';
import { HomeCardCarousel } from './HomeCardCarousel';
import { homeTypeLabel, isChildCapacityType } from '@/lib/homeTypeConstants';

interface HomeCardProps {
  home: HomeWithTrust;
}

export const HomeCard = ({ home }: HomeCardProps) => {
  const trustName = home.trusts?.name;
  const childrenTotal = (home.capacity_children_male || 0) + (home.capacity_children_female || 0);
  const elderlyTotal = (home.capacity_elderly_male || 0) + (home.capacity_elderly_female || 0);
  const totalCapacity = childrenTotal + elderlyTotal;
  const typeIcon = isChildCapacityType(home.type) ? (
    <Baby className="h-4 w-4" />
  ) : home.type === 'special_children' ? (
    <Heart className="h-4 w-4" />
  ) : (
    <Users className="h-4 w-4" />
  );

  return (
    <Card className="group card-hover overflow-hidden h-full flex flex-col">
      <div className="h-48 overflow-hidden">
        <HomeCardCarousel homeId={home.id} fallbackImage={home.image_url} className="h-full" />
      </div>
      
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <Badge variant="secondary" className="flex items-center gap-1 max-w-full">
            {typeIcon}
            <span className="truncate">{homeTypeLabel(home.type)}</span>
          </Badge>
        </div>
        
        <h3 className="font-display text-xl font-semibold mt-2">{home.name}</h3>
        
        {trustName && (
          <p className="text-sm text-primary">{trustName}</p>
        )}
      </CardHeader>

      <CardContent className="space-y-3 flex-1">
        <p className="text-sm text-muted-foreground line-clamp-2">{home.description}</p>
        
        <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <MapPin className="h-4 w-4" />
            {home.city}, {home.state}
          </span>
          {totalCapacity > 0 && (
            <span className="flex items-center gap-1">
              <Users className="h-4 w-4" />
              {totalCapacity} residents
            </span>
          )}
        </div>

        <div className="flex gap-2 flex-wrap">
          {childrenTotal > 0 && (
            <Badge variant="outline" className="text-xs">
              {childrenTotal} Children ({home.capacity_children_male || 0}M/{home.capacity_children_female || 0}F)
            </Badge>
          )}
          {elderlyTotal > 0 && (
            <Badge variant="outline" className="text-xs">
              {elderlyTotal} Elderly ({home.capacity_elderly_male || 0}M/{home.capacity_elderly_female || 0}F)
            </Badge>
          )}
        </div>
      </CardContent>

      <CardFooter className="gap-2 mt-auto">
        <Button asChild variant="outline" className="flex-1">
          <Link to={`/projects/${home.id}`}>View Details</Link>
        </Button>
        <Button asChild className="flex-1">
          <Link to={`/sponsor?home=${home.id}`}>Sponsor</Link>
        </Button>
      </CardFooter>
    </Card>
  );
};
