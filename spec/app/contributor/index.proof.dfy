// spec/app/contributor/index.md, "The highest pool among the projects with work left is the one to beat"
lemma lawTheHighestIsNeverNegative_ensures(pools: seq<int>)
  ensures (lawTheHighestIsNeverNegative(pools) == true)
{
  ProofLib.FoldLeftMax((top: int, pool: int) => (if (pool > top) then pool else top), 0, pools);
}

// spec/app/contributor/index.md, "Sloperator takes the best-paid project that still has work"
lemma take_ensures(q: Queue, id: string, pool: int, pools: seq<int>)
  ensures (inv(q) ==> canTake(q, id, pool, pools) ==> alwaysNotHeldWhileOff(take(q, id, pool, pools)))
  ensures (inv(q) ==> canTake(q, id, pool, pools) ==> alwaysTheMarkIsNeverNegative(take(q, id, pool, pools)))
  ensures (inv(q) ==> canTake(q, id, pool, pools) ==> alwaysTheProjectInHandPaysNoLessThanAnyOther(take(q, id, pool, pools)))
  ensures (inv(q) ==> canTake(q, id, pool, pools) ==> alwaysTheProjectInHandHasWorkLeft(take(q, id, pool, pools)))
  ensures (inv(q) ==> canTake(q, id, pool, pools) ==> alwaysNothingInHandWhileOff(take(q, id, pool, pools)))
{
  ProofLib.FoldLeftMax((top: int, pool: int) => (if (pool > top) then pool else top), 0, pools);
}

// spec/app/contributor/index.md, "The highest pool among the projects with work left is the one to beat"
lemma lawNoPoolIsAboveTheHighest_ensures(pools: seq<int>, at: int)
  ensures (lawNoPoolIsAboveTheHighest(pools, at) == true)
{
  ProofLib.FoldLeftMax((top: int, pool: int) => (if (pool > top) then pool else top), 0, pools);
}
