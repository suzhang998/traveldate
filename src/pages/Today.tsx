import { AroundToday } from '../components/around'

/** "Special today", its own page in the top bar: the weather where you are and what is happening around you. */
export function TodayPage() {
  return (
    <div className="page todaypage">
      <AroundToday />
    </div>
  )
}
